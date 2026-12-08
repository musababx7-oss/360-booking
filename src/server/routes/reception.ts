// Reception desk: today's list, who is inside now, manual check-out, shifts and cash.
import { createRoute, z } from "@hono/zod-openapi";
import { and, asc, count, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import * as s from "@db/schema";
import { ApiError } from "../lib/errors";
import { body, errors, json, router } from "../lib/router";
import { amountPaid, localDate, TZ } from "../lib/rules";
import { creditBalance } from "../lib/payments";
import { withActor } from "../lib/tx";
import { requireRole } from "../middleware/auth";
import type { Db, Tx } from "../types";
import { CashPayment, Payment, Shift, ShiftClose } from "../validation/bookings";
import { IdParam } from "../validation/common";
import { UserIdParam } from "../validation/payments";
import { AdminSummary, CheckoutResult, CurrentShift, Me, NowInside, ReceptionUser, TodayItem } from "../validation/reception";

// The desk is reception's: the manager does not take cash, check people in or out, or see the desk lists.
const staff = [requireRole("reception")];
// Shifts: reception for the desk; the manager only for paying out credit in cash from their own shift.
const shiftUsers = [requireRole("reception", "manager")];

// The columns each response shows.
const shiftColumns = {
  id: s.shifts.id, staffId: s.shifts.staffId, openedAt: s.shifts.openedAt, closedAt: s.shifts.closedAt,
  expectedCash: s.shifts.expectedCash, countedCash: s.shifts.countedCash,
};
const paymentColumns = {
  id: s.payments.id, amount: s.payments.amount, method: s.payments.method, status: s.payments.status,
  receiptNo: s.payments.receiptNo, bookingId: s.payments.bookingId, subscriptionId: s.payments.subscriptionId,
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const bookingDue = async (q: Db | Tx, id: string, price: number) => Math.max(round2(price - (await amountPaid(q, { bookingId: id }))), 0);

/** Cash that should be in the drawer for a shift: cash charges − cash refunds − cash credit payouts. */
async function shiftCash(q: Db | Tx, shiftId: string) {
  const [sumRow] = await q.select({
    total: sql<string>`coalesce(sum(case when ${s.payments.kind} = 'charge' then ${s.payments.amount} else -${s.payments.amount} end), 0)`,
  }).from(s.payments).where(and(eq(s.payments.shiftId, shiftId), eq(s.payments.method, "cash"), eq(s.payments.status, "paid")));
  const [payouts] = await q.select({ total: sql<string>`coalesce(sum(${s.creditEntries.amount}), 0)` })
    .from(s.creditEntries).where(and(eq(s.creditEntries.shiftId, shiftId), eq(s.creditEntries.payoutMethod, "cash")));
  return round2(Number(sumRow.total) + Number(payouts.total));
}

export const receptionRoutes = router()
  .openapi(
    createRoute({ method: "get", path: "/me", tags: ["Account"], summary: "My profile (never the full ID number)",
      middleware: [requireRole()], responses: { 200: json(Me), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const [u] = await c.get("db").select({
        id: s.user.id, name: s.user.name, email: s.user.email, phoneNumber: s.user.phoneNumber, role: s.user.role,
        status: s.user.status, otpChannel: s.user.otpChannel, nationalIdLast4: s.user.nationalIdLast4,
      }).from(s.user).where(eq(s.user.id, me.id));
      return c.json(u, 200);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/reception/today", tags: ["Reception"],
      summary: "Today's expected people with photo and the last 4 ID digits",
      middleware: staff, responses: { 200: json(z.array(TodayItem)), ...errors } }),
    async (c) => {
      const today = localDate(c.get("now")());
      const dayStart = new Date(`${today}T00:00:00${TZ}`);
      const dayEnd = new Date(dayStart.getTime() + 86_400_000);
      const rows = await c.get("db")
        .select({
          bookingId: s.bookings.id, kind: s.bookings.kind, spaceName: s.spaces.name, startsAt: s.bookings.startsAt,
          endsAt: s.bookings.endsAt, status: s.bookings.status, paymentMethod: s.bookings.paymentMethod, price: s.bookings.price,
          user: { id: s.user.id, name: s.user.name, nationalIdLast4: s.user.nationalIdLast4, photoKey: s.user.photoKey },
        })
        .from(s.bookings)
        .innerJoin(s.spaces, eq(s.spaces.id, s.bookings.spaceId))
        .innerJoin(s.user, eq(s.user.id, s.bookings.userId))
        .where(and(
          inArray(s.bookings.status, ["pending_payment", "confirmed", "checked_in", "completed"]),
          lt(s.bookings.startsAt, dayEnd), gt(s.bookings.endsAt, dayStart),
        ))
        .orderBy(asc(s.bookings.startsAt), asc(s.user.name));
      const db = c.get("db");
      const out = await Promise.all(rows.map(async ({ price, ...r }) => ({ ...r, amountDue: await bookingDue(db, r.bookingId, price) })));
      return c.json(out, 200);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/reception/now", tags: ["Reception"],
      summary: "Who is inside the space right now (open visits)",
      middleware: staff, responses: { 200: json(NowInside), ...errors } }),
    async (c) => {
      const db = c.get("db");
      const people = await db
        .select({ visitId: s.visits.id, userId: s.user.id, name: s.user.name, photoKey: s.user.photoKey, checkinAt: s.visits.checkinAt })
        .from(s.visits).innerJoin(s.user, eq(s.user.id, s.visits.userId))
        .where(isNull(s.visits.checkoutAt)).orderBy(asc(s.visits.checkinAt));
      const [cap] = await db.select({ n: count() }).from(s.spaces)
        .where(and(inArray(s.spaces.kind, ["seat", "desk"]), eq(s.spaces.status, "active")));
      return c.json({
        inside: people.length,
        capacity: cap.n,
        people,
      }, 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/reception/visits/{id}/checkout", tags: ["Reception"],
      summary: "Check out someone who left without tapping",
      middleware: staff, request: { params: IdParam }, responses: { 200: json(CheckoutResult), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const { id } = c.req.valid("param");
      const now = c.get("now")();
      const visit = await withActor(c.get("db"), me.id, async (tx) => {
        const [v] = await tx.update(s.visits).set({ checkoutAt: now, checkoutType: "staff" })
          .where(and(eq(s.visits.id, id), isNull(s.visits.checkoutAt))).returning();
        if (!v) throw new ApiError(404, "not_found", "No open visit with that id.");
        await tx.insert(s.auditLog).values({
          actorId: me.id, entity: "visits", entityId: v.id, action: "update", after: { checkoutType: "staff", checkoutAt: now.toISOString() },
        });
        return v;
      });
      return c.json({ visitId: visit.id, checkoutAt: visit.checkoutAt! }, 200);
    },
  )

  // ---------- shifts ----------
  .openapi(
    createRoute({ method: "post", path: "/shifts", tags: ["Reception"], summary: "Open my cash shift",
      middleware: shiftUsers, responses: { 201: json(Shift, "Opened"), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const [row] = await withActor(c.get("db"), me.id, (tx) => tx.insert(s.shifts).values({ staffId: me.id }).returning(shiftColumns));
      return c.json({ ...row, difference: null }, 201);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/shifts/{id}/close", tags: ["Reception"],
      summary: "Close my shift: compares counted cash with the cash recorded in it",
      middleware: shiftUsers, request: { params: IdParam, ...body(ShiftClose) }, responses: { 200: json(Shift), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const { id } = c.req.valid("param");
      const { countedCash } = c.req.valid("json");
      const now = c.get("now")();
      const row = await withActor(c.get("db"), me.id, async (tx) => {
        const [shift] = await tx.select().from(s.shifts).where(eq(s.shifts.id, id)).for("update");
        if (!shift || shift.staffId !== me.id) throw new ApiError(404, "not_found", "Shift not found.");
        if (shift.closedAt) throw new ApiError(409, "wrong_state", "This shift is already closed.");
        const [closed] = await tx.update(s.shifts)
          .set({ closedAt: now, expectedCash: await shiftCash(tx, id), countedCash })
          .where(eq(s.shifts.id, id)).returning(shiftColumns);
        return closed;
      });
      return c.json({ ...row, difference: Math.round((row.countedCash! - row.expectedCash!) * 100) / 100 }, 200);
    },
  )

  .openapi(
    createRoute({ method: "get", path: "/shifts/current", tags: ["Reception"], summary: "My open shift, if any, and the cash recorded in it so far",
      middleware: shiftUsers, responses: { 200: json(CurrentShift), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const db = c.get("db");
      const [shift] = await db.select(shiftColumns).from(s.shifts).where(and(eq(s.shifts.staffId, me.id), isNull(s.shifts.closedAt)));
      if (!shift) return c.json({ shift: null, cashTotal: 0 }, 200);
      return c.json({ shift: { ...shift, difference: null }, cashTotal: await shiftCash(db, shift.id) }, 200);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/reception/users/{id}", tags: ["Reception"],
      summary: "A member at the desk: plans and bookings with what is due, credit, and whether they are inside",
      middleware: staff, request: { params: UserIdParam }, responses: { 200: json(ReceptionUser), ...errors } }),
    async (c) => {
      const db = c.get("db");
      const { id } = c.req.valid("param");
      const now = c.get("now")();
      const [user] = await db.select({
        id: s.user.id, name: s.user.name, email: s.user.email, phoneNumber: s.user.phoneNumber, nationalIdLast4: s.user.nationalIdLast4,
        photoKey: s.user.photoKey, status: s.user.status,
        hasActiveDevice: sql<boolean>`exists (select 1 from attendance_devices d where d.user_id = "user"."id" and d.revoked_at is null)`,
      }).from(s.user).where(eq(s.user.id, id));
      if (!user) throw new ApiError(404, "not_found", "User not found.");
      const subs = await db.select({
        id: s.subscriptions.id, planName: s.plans.name, startsAt: s.subscriptions.startsAt, endsAt: s.subscriptions.endsAt,
        status: s.subscriptions.status, price: s.subscriptions.pricePaid, payBy: s.subscriptions.payBy,
      }).from(s.subscriptions).innerJoin(s.plans, eq(s.plans.id, s.subscriptions.planId)).where(and(
        eq(s.subscriptions.userId, id), inArray(s.subscriptions.status, ["pending_payment", "active", "frozen"]), gt(s.subscriptions.endsAt, now),
      )).orderBy(asc(s.subscriptions.startsAt));
      const dayStart = new Date(`${localDate(now)}T00:00:00${TZ}`);
      const books = await db.select({
        id: s.bookings.id, kind: s.bookings.kind, spaceName: s.spaces.name, startsAt: s.bookings.startsAt, endsAt: s.bookings.endsAt,
        status: s.bookings.status, paymentMethod: s.bookings.paymentMethod, price: s.bookings.price,
      }).from(s.bookings).innerJoin(s.spaces, eq(s.spaces.id, s.bookings.spaceId)).where(and(
        eq(s.bookings.userId, id), inArray(s.bookings.status, ["pending_payment", "confirmed", "checked_in"]), gt(s.bookings.endsAt, dayStart),
      )).orderBy(asc(s.bookings.startsAt)).limit(50);
      const [inside] = await db.select({ id: s.visits.id }).from(s.visits).where(and(eq(s.visits.userId, id), isNull(s.visits.checkoutAt)));
      return c.json({
        user,
        subscriptions: await Promise.all(subs.map(async ({ price, ...x }) => ({
          ...x, amountDue: x.status === "pending_payment" ? Math.max(round2(price - (await amountPaid(db, { subscriptionId: x.id }))), 0) : 0,
        }))),
        bookings: await Promise.all(books.map(async ({ price, ...b }) => ({ ...b, amountDue: await bookingDue(db, b.id, price) }))),
        credit: await creditBalance(db, id),
        insideVisitId: inside?.id ?? null,
      }, 200);
    },
  )

  .openapi(
    createRoute({ method: "get", path: "/admin/summary", tags: ["Admin"],
      summary: "The manager's home: money taken on a day, bookings that day, who is inside, what waits for review",
      middleware: [requireRole("manager")],
      request: { query: z.object({ date: z.iso.date().optional().openapi({ param: { name: "date", in: "query" } }) }) },
      responses: { 200: json(AdminSummary), ...errors } }),
    async (c) => {
      const db = c.get("db");
      const day = c.req.valid("query").date ?? localDate(c.get("now")());
      const dayStart = new Date(`${day}T00:00:00${TZ}`);
      const dayEnd = new Date(dayStart.getTime() + 86_400_000);
      // Money received that day: paid charges minus refunds, cash and DPay. Paying with credit is not new money.
      const [money] = await db.select({
        cash: sql<string>`coalesce(sum(case when "payments"."method" = 'cash' then (case when "payments"."kind" = 'charge' then "payments"."amount" else -"payments"."amount" end) end), 0)`,
        online: sql<string>`coalesce(sum(case when "payments"."method" = 'dpay' then (case when "payments"."kind" = 'charge' then "payments"."amount" else -"payments"."amount" end) end), 0)`,
      }).from(s.payments).where(and(
        eq(s.payments.status, "paid"), sql`coalesce("payments"."paid_at", "payments"."created_at") >= ${dayStart}`, sql`coalesce("payments"."paid_at", "payments"."created_at") < ${dayEnd}`,
      ));
      const [counts] = await db.select({
        bookings: sql<number>`(select count(*)::int from bookings b where b.status in ('pending_payment','confirmed','checked_in','completed') and b.starts_at < ${dayEnd} and b.ends_at > ${dayStart})`,
        inside: sql<number>`(select count(*)::int from visits v where v.checkout_at is null)`,
        capacity: sql<number>`(select count(*)::int from spaces sp where sp.kind in ('seat','desk') and sp.status = 'active')`,
        review: sql<number>`(select count(*)::int from visits v where v.needs_review and v.reviewed_at is null)`,
        strikes: sql<number>`(select count(*)::int from sharing_strikes st where st.confirmed_at is null and st.dismissed_at is null)`,
      }).from(sql`(select 1) as one`);
      const cash = round2(Number(money.cash));
      const online = round2(Number(money.online));
      return c.json({
        date: day, revenueToday: round2(cash + online), cashToday: cash, onlineToday: online, bookingsToday: counts.bookings,
        insideNow: counts.inside, capacity: counts.capacity, pendingReview: counts.review, pendingStrikes: counts.strikes,
      }, 200);
    },
  )

  // ---------- cash ----------
  .openapi(
    createRoute({ method: "post", path: "/payments/cash", tags: ["Reception"],
      summary: "Record cash for a cash booking or a subscription. Needs my open shift and a receipt number.",
      middleware: staff, request: body(CashPayment), responses: { 201: json(Payment, "Recorded"), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const input = c.req.valid("json");
      const now = c.get("now")();
      const payment = await withActor(c.get("db"), me.id, async (tx) => {
        // FOR SHARE: the shift cannot be closed while this payment is being recorded into it.
        const [shift] = await tx.select().from(s.shifts).where(and(eq(s.shifts.staffId, me.id), isNull(s.shifts.closedAt))).for("share");
        if (!shift) throw new ApiError(422, "no_open_shift", "Open your shift before taking cash.");

        let userId: string;
        let due: number;
        if (input.bookingId) {
          const [b] = await tx.select().from(s.bookings).where(eq(s.bookings.id, input.bookingId)).for("update");
          if (!b) throw new ApiError(404, "not_found", "Booking not found.");
          if (b.paymentMethod !== "cash") {
            throw new ApiError(422, "not_cash_booking", "This booking was not set to be paid in cash.");
          }
          if (b.status !== "pending_payment") throw new ApiError(409, "wrong_state", `The booking is ${b.status}.`);
          due = Math.round((b.price - (await amountPaid(tx, { bookingId: b.id }))) * 100) / 100;
          userId = b.userId;
        } else {
          const [sub] = await tx.select().from(s.subscriptions).where(eq(s.subscriptions.id, input.subscriptionId!)).for("update");
          if (!sub) throw new ApiError(404, "not_found", "Subscription not found.");
          if (sub.status !== "pending_payment") throw new ApiError(409, "wrong_state", `The subscription is ${sub.status}.`);
          if (sub.payBy && sub.payBy < now) throw new ApiError(409, "expired", "The time to pay for this subscription has passed.");
          due = Math.round((sub.pricePaid - (await amountPaid(tx, { subscriptionId: sub.id }))) * 100) / 100;
          userId = sub.userId;
        }
        if (input.amount !== due) {
          throw new ApiError(422, "amount_mismatch", `The amount due is ${due} LYD.`, { due });
        }

        const [p] = await tx.insert(s.payments).values({
          kind: "charge", purpose: input.bookingId ? "booking" : "subscription", userId, bookingId: input.bookingId ?? null, subscriptionId: input.subscriptionId ?? null,
          amount: input.amount, method: "cash", status: "paid", receiptNo: input.receiptNo,
          staffId: me.id, shiftId: shift.id, paidAt: now,
        }).returning(paymentColumns);

        if (input.bookingId) {
          await tx.update(s.bookings).set({ status: "confirmed", payBy: null }).where(eq(s.bookings.id, input.bookingId));
        } else {
          await tx.update(s.subscriptions).set({ status: "active" }).where(eq(s.subscriptions.id, input.subscriptionId!));
          // Seat days booked while the subscription was unpaid are now confirmed.
          await tx.update(s.bookings).set({ status: "confirmed" })
            .where(and(eq(s.bookings.subscriptionId, input.subscriptionId!), eq(s.bookings.status, "pending_payment")));
        }
        return p;
      });
      return c.json(payment, 201);
    },
  );
