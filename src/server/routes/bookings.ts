// Availability, booking a seat or room, and cancel / extend / restore.
import { createRoute, z } from "@hono/zod-openapi";
import { and, asc, desc, eq, gt, inArray, isNull, lt, sql, sum, type SQL } from "drizzle-orm";
import * as s from "@db/schema";
import { ApiError } from "../lib/errors";
import { body, errors, json, router } from "../lib/router";
import {
  ACTIVE_BOOKING, amountPaid, checkCanBook, countedAmount, countsForBooking, checkRoomTimes, expireUnpaid, localDate, openingWindow, roomMinutesBookedOnDay, roomPrice,
  usableSubscription,
} from "../lib/rules";
import { cancelBooking } from "../lib/cancel";
import { bookSeatForDay } from "../lib/seats";
import { withActor } from "../lib/tx";
import { requireRole } from "../middleware/auth";
import type { Db, Tx } from "../types";
import {
  Availability, AvailabilityQuery, Booking, BookingCreate, BookingPatch, BookingResult, Extension,
} from "../validation/bookings";
import { IdParam } from "../validation/common";

const signedIn = [requireRole()];

/** Bookings as the API shows them, with space name and money, in one query. Internal columns (changedBy, releasedAt, …) stay in. */
async function bookingViews(q: Db | Tx, where: SQL) {
  const b = s.bookings;
  const rows = await q
    .select({
      id: b.id, kind: b.kind, spaceId: b.spaceId, spaceName: s.spaces.name, userId: b.userId, subscriptionId: b.subscriptionId,
      startsAt: b.startsAt, endsAt: b.endsAt, attendees: b.attendees, status: b.status, paymentMethod: b.paymentMethod,
      source: b.source, payBy: b.payBy, amountDue: b.price,
      amountPaid: sql<string>`coalesce(sum(${countedAmount}), 0)`,
    })
    .from(b)
    .innerJoin(s.spaces, eq(s.spaces.id, b.spaceId))
    .leftJoin(s.payments, and(eq(s.payments.bookingId, b.id), eq(s.payments.status, "paid"), countsForBooking))
    .where(where)
    .groupBy(b.id, s.spaces.name)
    .orderBy(desc(b.startsAt))
    .limit(100);
  return rows.map((r) => ({ ...r, amountPaid: Math.round(Number(r.amountPaid) * 100) / 100 }));
}
const present = async (q: Db | Tx, id: string) => (await bookingViews(q, eq(s.bookings.id, id)))[0];

/** Room minutes left in a subscription's balance. */
async function roomMinutesLeft(q: Db | Tx, sub: typeof s.subscriptions.$inferSelect) {
  const [row] = await q.select({ used: sum(s.usageEntries.quantity) }).from(s.usageEntries)
    .where(and(eq(s.usageEntries.subscriptionId, sub.id), eq(s.usageEntries.kind, "room_minutes"), isNull(s.usageEntries.reversedAt)));
  return sub.roomMinutesQuota - Number(row?.used ?? 0);
}

export const bookingRoutes = router()
  .openapi(
    createRoute({ method: "get", path: "/availability", tags: ["Bookings"], summary: "Free seats, or busy times of each room, on a date",
      request: { query: AvailabilityQuery }, responses: { 200: json(Availability), ...errors } }),
    async (c) => {
      const { date, kind } = c.req.valid("query");
      const db = c.get("db");
      const win = await openingWindow(db, date);
      const busy = await db.select({ spaceId: s.bookings.spaceId, startsAt: s.bookings.startsAt, endsAt: s.bookings.endsAt })
        .from(s.bookings)
        .where(and(
          eq(s.bookings.kind, kind), inArray(s.bookings.status, [...ACTIVE_BOOKING]),
          lt(s.bookings.startsAt, win.closesAt), gt(s.bookings.endsAt, win.opensAt),
        ))
        .orderBy(asc(s.bookings.startsAt));
      const spaces = await db.select().from(s.spaces)
        .where(and(eq(s.spaces.kind, kind), eq(s.spaces.status, "active"))).orderBy(asc(s.spaces.name));

      if (kind === "seat") {
        const taken = new Set(busy.map((b) => b.spaceId));
        return c.json({ date, ...win, seats: { total: spaces.length, free: spaces.filter((x) => !taken.has(x.id)).length } }, 200);
      }
      return c.json({
        date, ...win,
        rooms: spaces.map((r) => ({
          spaceId: r.id, name: r.name, capacity: r.capacity, slotMinutes: r.slotMinutes!, hourlyPrice: r.hourlyPrice!,
          busy: busy.filter((b) => b.spaceId === r.id).map(({ startsAt, endsAt }) => ({ startsAt, endsAt })),
        })),
      }, 200);
    },
  )

  .openapi(
    createRoute({ method: "post", path: "/bookings", tags: ["Bookings"],
      summary: "Book a seat for a day (the platform picks a free seat) or a room for a time range",
      middleware: signedIn, request: body(BookingCreate), responses: { 201: json(Booking, "Created"), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const input = c.req.valid("json");
      const now = c.get("now")();
      const today = localDate(now);
      // Staff may book for another user (walk-in); everyone else only for themselves.
      if (me.role === "manager") throw new ApiError(403, "forbidden", "The manager account cannot book or use the reception desk.");
      const forOther = !!input.userId && input.userId !== me.id;
      if (forOther && me.role !== "reception") {
        throw new ApiError(403, "forbidden", "Only reception can book for someone else.");
      }
      const userId = forOther ? input.userId! : me.id;
      const source = forOther ? "walk_in" : "online";

      const booking = await withActor(c.get("db"), me.id, async (tx) => {
        const [target] = await tx.select().from(s.user).where(eq(s.user.id, userId));
        if (!target) throw new ApiError(404, "not_found", "User not found.");
        checkCanBook(target, now);
        await expireUnpaid(tx, now);
        const [settings] = await tx.select().from(s.settings);
        if (!settings) throw new ApiError(422, "not_configured", "The manager has not set up the platform settings yet.");

        if (input.kind === "seat") {
          if (input.date < today) throw new ApiError(422, "past", "That day has passed.");
          return bookSeatForDay(tx, { userId, subscriptionId: input.subscriptionId, date: input.date, now, source });
        }

        // ---------- room ----------
        const startsAt = new Date(input.startsAt);
        const endsAt = new Date(input.endsAt);
        if (startsAt <= now) throw new ApiError(422, "past", "The start time has passed.");
        const [room] = await tx.select().from(s.spaces)
          .where(and(eq(s.spaces.id, input.spaceId), eq(s.spaces.kind, "room"), eq(s.spaces.status, "active")));
        if (!room) throw new ApiError(404, "not_found", "Room not found.");
        if (input.attendees > room.capacity) throw new ApiError(422, "capacity", `This room holds ${room.capacity} people.`);
        const win = await openingWindow(tx, localDate(startsAt));
        const minutes = checkRoomTimes(room, startsAt, endsAt, win);
        const already = await roomMinutesBookedOnDay(tx, userId, room.id, win.opensAt, win.closesAt);
        if (already + minutes > room.dailyCapMinutes!) {
          throw new ApiError(422, "daily_cap", `At most ${room.dailyCapMinutes} minutes a day in this room.`, { alreadyBooked: already });
        }

        let subscriptionId: string | null = null;
        if (input.paymentMethod === "included") {
          const sub = await usableSubscription(tx, input.subscriptionId!, userId, startsAt, endsAt);
          if (sub.status !== "active") throw new ApiError(422, "subscription_inactive", "The subscription is not paid yet.");
          const left = await roomMinutesLeft(tx, sub);
          if (left < minutes) throw new ApiError(422, "insufficient_balance", `Only ${left} room minutes left this period.`, { left });
          subscriptionId = sub.id;
        }

        const [b] = await tx.insert(s.bookings).values({
          kind: "room", spaceId: room.id, userId, subscriptionId, startsAt, endsAt, attendees: input.attendees,
          status: input.paymentMethod === "included" ? "confirmed" : "pending_payment",
          paymentMethod: input.paymentMethod, source,
          price: input.paymentMethod === "included" ? 0 : roomPrice(room, minutes),
          payBy: input.paymentMethod === "online" ? new Date(now.getTime() + settings.payHoldMin * 60000)
            : input.paymentMethod === "cash" ? startsAt : null,
        }).returning({ id: s.bookings.id });
        if (subscriptionId) {
          await tx.insert(s.usageEntries).values({ userId, subscriptionId, kind: "room_minutes", quantity: minutes, bookingId: b.id });
        }
        return b;
      });

      return c.json(await present(c.get("db"), booking.id), 201);
    },
  )

  .openapi(
    createRoute({ method: "get", path: "/me/bookings", tags: ["Bookings"], summary: "My bookings, newest first",
      middleware: signedIn, responses: { 200: json(z.array(Booking)), ...errors } }),
    async (c) => {
      return c.json(await bookingViews(c.get("db"), eq(s.bookings.userId, c.get("user")!.id)), 200);
    },
  )

  .openapi(
    createRoute({ method: "patch", path: "/bookings/{id}", tags: ["Bookings"],
      summary: "Cancel (owner or reception), extend (reception, if the space is free) or restore a released booking",
      middleware: signedIn, request: { params: IdParam, ...body(BookingPatch) }, responses: { 200: json(BookingResult), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      if (me.role === "manager") throw new ApiError(403, "forbidden", "The manager account cannot book or use the reception desk.");
      const staff = me.role === "reception";
      const { id } = c.req.valid("param");
      const action = c.req.valid("json");
      const now = c.get("now")();

      const result = await withActor(c.get("db"), me.id, async (tx) => {
        const [b] = await tx.select().from(s.bookings).where(eq(s.bookings.id, id)).for("update");
        if (!b || (b.userId !== me.id && !staff)) throw new ApiError(404, "not_found", "Booking not found.");
        const [space] = await tx.select().from(s.spaces).where(eq(s.spaces.id, b.spaceId));
        const changedBy = staff ? me.id : null;

        if (action.action === "cancel") {
          if (b.status !== "pending_payment" && b.status !== "confirmed") {
            throw new ApiError(409, "wrong_state", `A ${b.status} booking cannot be cancelled.`);
          }
          const started = now >= b.startsAt;
          if (started && !staff) throw new ApiError(409, "already_started", "A booking that has started can only be cancelled by reception.");
          if (staff && !action.reason) throw new ApiError(422, "reason_required", "Write why reception is cancelling this booking.");
          // The refund goes to account credit; the manager can pay credit out in cash or by bank.
          return cancelBooking(tx, b, { now, reason: action.reason ?? null, changedBy, actorId: me.id });
        }

        if (action.action === "extend") {
          if (!staff) throw new ApiError(403, "forbidden", "Only reception can extend a booking.");
          if (!ACTIVE_BOOKING.includes(b.status as (typeof ACTIVE_BOOKING)[number])) {
            throw new ApiError(409, "wrong_state", `A ${b.status} booking cannot be extended.`);
          }
          if (b.kind !== "room") throw new ApiError(422, "rule_violation", "A seat booking already covers the whole day.");
          if (b.paymentMethod === "online") {
            // F19: the original must be paid; the added time is a separate payment and reverts alone if unpaid.
            if (b.status === "pending_payment" || (await amountPaid(tx, { bookingId: b.id })) < b.price) {
              throw new ApiError(422, "unpaid_booking", "Pay for the booking first, then extend it.");
            }
            const [pending] = await tx.select({ id: s.bookingExtensions.id }).from(s.bookingExtensions)
              .where(and(eq(s.bookingExtensions.bookingId, b.id), eq(s.bookingExtensions.status, "pending_payment")));
            if (pending) throw new ApiError(409, "extension_pending", "This booking already has an unpaid extension.");
          }
          const endsAt = new Date(action.endsAt);
          if (endsAt <= b.endsAt) throw new ApiError(422, "rule_violation", "The new end must be later than the current end.");
          const win = await openingWindow(tx, localDate(b.startsAt));
          const minutes = checkRoomTimes(space, b.startsAt, endsAt, win);
          const extra = minutes - (b.endsAt.getTime() - b.startsAt.getTime()) / 60000;
          const others = await roomMinutesBookedOnDay(tx, b.userId, space.id, win.opensAt, win.closesAt, b.id);
          if (others + minutes > space.dailyCapMinutes!) {
            throw new ApiError(422, "daily_cap", `At most ${space.dailyCapMinutes} minutes a day in this room.`);
          }

          let extraPrice = 0;
          if (b.paymentMethod === "online") {
            const price = roomPrice(space, extra);
            // Moving ends_at now makes the EXCLUDE constraint hold the added time (a clash gives 409 conflict).
            await tx.update(s.bookings).set({ endsAt, changedBy }).where(eq(s.bookings.id, id));
            if (price <= 0) return {};
            const [settings] = await tx.select().from(s.settings);
            if (!settings) throw new ApiError(422, "not_configured", "The manager has not set up the platform settings yet.");
            const [ext] = await tx.insert(s.bookingExtensions).values({
              bookingId: b.id, oldEndsAt: b.endsAt, newEndsAt: endsAt, minutes: extra, price,
              payBy: new Date(now.getTime() + settings.payHoldMin * 60_000), createdBy: me.id,
            }).returning();
            return { extension: { id: ext.id, price: ext.price, payBy: ext.payBy, status: ext.status } };
          }
          if (b.paymentMethod === "included") {
            const [sub] = await tx.select().from(s.subscriptions).where(eq(s.subscriptions.id, b.subscriptionId!)).for("update");
            if (sub.status !== "active") throw new ApiError(422, "subscription_inactive", `The subscription is ${sub.status}.`);
            if (sub.endsAt < endsAt) throw new ApiError(422, "outside_subscription", "The new end is after the subscription ends.");
            const left = await roomMinutesLeft(tx, sub);
            if (left < extra) throw new ApiError(422, "insufficient_balance", `Only ${left} room minutes left this period.`, { left });
            await tx.insert(s.usageEntries).values({ userId: b.userId, subscriptionId: sub.id, kind: "room_minutes", quantity: extra, bookingId: b.id });
          } else {
            // Cash: the added time is paid now, into reception's open shift, with its own receipt.
            extraPrice = roomPrice(space, extra);
            if (action.amount === undefined || action.receiptNo === undefined) {
              throw new ApiError(422, "payment_required", `Take ${extraPrice} LYD and send amount and receiptNo.`, { due: extraPrice });
            }
            if (action.amount !== extraPrice) {
              throw new ApiError(422, "amount_mismatch", `The amount due is ${extraPrice} LYD.`, { due: extraPrice });
            }
            const [shift] = await tx.select().from(s.shifts)
              .where(and(eq(s.shifts.staffId, me.id), isNull(s.shifts.closedAt))).for("share");
            if (!shift) throw new ApiError(422, "no_open_shift", "Open your shift before taking cash.");
            await tx.insert(s.payments).values({
              kind: "charge", purpose: "booking", userId: b.userId, bookingId: b.id, amount: extraPrice, method: "cash", status: "paid",
              receiptNo: action.receiptNo, staffId: me.id, shiftId: shift.id, paidAt: now,
            });
          }
          // The EXCLUDE constraint refuses the update if someone else holds the room in the added time.
          await tx.update(s.bookings).set({ endsAt, price: b.price + extraPrice, changedBy }).where(eq(s.bookings.id, id));
          return {};
        }

        // restore
        if (b.status !== "released" || !b.releasedAt) throw new ApiError(409, "wrong_state", "Only a released booking can be restored.");
        const [settings] = await tx.select().from(s.settings);
        if (!settings) throw new ApiError(422, "not_configured", "The manager has not set up the platform settings yet.");
        const deadline = new Date(b.releasedAt.getTime() + settings.restoreWindowMin * 60000);
        if (now > deadline || now >= b.endsAt) throw new ApiError(409, "restore_window_over", "The restore window has passed.");
        if (b.kind === "room") {
          const win = await openingWindow(tx, localDate(b.startsAt));
          const others = await roomMinutesBookedOnDay(tx, b.userId, space.id, win.opensAt, win.closesAt, b.id);
          if (others + (b.endsAt.getTime() - b.startsAt.getTime()) / 60000 > space.dailyCapMinutes!) {
            throw new ApiError(422, "daily_cap", `At most ${space.dailyCapMinutes} minutes a day in this room.`);
          }
        }
        const paid = await amountPaid(tx, { bookingId: id });
        // The EXCLUDE constraints refuse the restore if the place was taken meanwhile.
        await tx.update(s.bookings)
          .set({ status: paid >= b.price ? "confirmed" : "pending_payment", releasedAt: null, restoredAt: now, changedBy })
          .where(eq(s.bookings.id, id));
        return {};
      });

      const booking = await present(c.get("db"), id);
      return c.json({ booking, ...result }, 200);
    },
  )

  .openapi(
    createRoute({ method: "get", path: "/bookings/{id}/extensions", tags: ["Bookings"], summary: "Added time on a booking and its payment state",
      middleware: signedIn, request: { params: IdParam }, responses: { 200: json(z.array(Extension)), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const { id } = c.req.valid("param");
      const db = c.get("db");
      const [b] = await db.select({ userId: s.bookings.userId }).from(s.bookings).where(eq(s.bookings.id, id));
      if (!b || (b.userId !== me.id && me.role !== "reception" && me.role !== "manager")) {
        throw new ApiError(404, "not_found", "Booking not found.");
      }
      const e = s.bookingExtensions;
      const list = await db.select({
        id: e.id, oldEndsAt: e.oldEndsAt, newEndsAt: e.newEndsAt, minutes: e.minutes, price: e.price,
        status: e.status, payBy: e.payBy, paidAt: e.paidAt,
      }).from(e).where(eq(e.bookingId, id)).orderBy(asc(e.createdAt));
      return c.json(list, 200);
    },
  );
