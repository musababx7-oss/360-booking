// Business rules used by several routes. Every value comes from the database, never from constants.
import { and, eq, gt, inArray, lt, sql } from "drizzle-orm";
import * as s from "@db/schema";
import { ApiError } from "./errors";
import type { Db, Tx } from "../types";

type Q = Db | Tx;
export const ACTIVE_BOOKING = ["pending_payment", "confirmed", "checked_in"] as const;
/** Libya is UTC+2 all year (no daylight saving). */
export const TZ = "+02:00";
const TZ_MS = 2 * 60 * 60 * 1000;

/** YYYY-MM-DD of a moment, in Libya time. */
export const localDate = (d: Date) => new Date(d.getTime() + TZ_MS).toISOString().slice(0, 10);

/** What some minutes of a room cost at its current hourly price. Stored on the booking when booked or extended. */
export const roomPrice = (room: Pick<typeof s.spaces.$inferSelect, "hourlyPrice">, minutes: number) =>
  Math.round((room.hourlyPrice! * minutes) / 60 * 100) / 100;

/** A suspension counts only until suspended_until. */
export const isSuspended = (u: { status: string; suspendedUntil: Date | null }, now: Date) =>
  u.status === "suspended" && (!u.suspendedUntil || u.suspendedUntil > now);

/** The person a booking or a plan is for must not be suspended and must have confirmed both email and phone. */
export function checkCanBook(u: typeof s.user.$inferSelect, now: Date) {
  if (isSuspended(u, now)) throw new ApiError(403, "suspended", "This account is suspended.");
  if (!u.emailVerified || !u.phoneNumberVerified) {
    throw new ApiError(403, "not_verified", "Confirm the email and the phone number before booking.");
  }
}

/**
 * Cancels unpaid subscriptions and bookings whose pay-by time has passed, so they stop holding desks, lockers, seats and rooms.
 * The worker job is the main path; this runs on each booking and purchase as a safety net.
 * Cancelled, not released: released means a no-show and opens the restore window.
 */
/**
 * Ends pending extensions: unpaid past pay_by (when `bookingId` is not given), or all pending ones of a booking that is
 * being cancelled or released. Only the added time goes back; the paid original booking is not touched.
 */
export async function expireExtensions(q: Q, now: Date, bookingId?: string) {
  const ended = await q.update(s.bookingExtensions).set({ status: "expired" })
    .where(and(
      eq(s.bookingExtensions.status, "pending_payment"),
      bookingId ? eq(s.bookingExtensions.bookingId, bookingId) : lt(s.bookingExtensions.payBy, now),
    ))
    .returning();
  for (const e of ended) {
    await q.update(s.bookings).set({ endsAt: e.oldEndsAt })
      .where(and(eq(s.bookings.id, e.bookingId), eq(s.bookings.endsAt, e.newEndsAt)));
  }
  return ended.length;
}

/** Returns how many rows it ended (extensions, bookings and subscriptions). */
export async function expireUnpaid(q: Q, now: Date) {
  let n = await expireExtensions(q, now);
  const bookings = await q.update(s.bookings).set({ status: "cancelled", cancelReason: "not paid in time" })
    .where(and(eq(s.bookings.status, "pending_payment"), lt(s.bookings.payBy, now)))
    .returning({ id: s.bookings.id });
  n += bookings.length;
  const expired = await q.update(s.subscriptions).set({ status: "cancelled" })
    .where(and(eq(s.subscriptions.status, "pending_payment"), lt(s.subscriptions.payBy, now)))
    .returning({ id: s.subscriptions.id });
  if (!expired.length) return n;
  const seats = await q.update(s.bookings).set({ status: "cancelled", cancelReason: "subscription not paid in time" })
    .where(and(inArray(s.bookings.subscriptionId, expired.map((x) => x.id)), eq(s.bookings.status, "pending_payment")))
    .returning({ id: s.bookings.id });
  return n + expired.length + seats.length;
}

/** Opening and closing time of a local date; refuses closed weekdays and holidays. */
export async function openingWindow(q: Q, date: string) {
  const [holiday] = await q.select().from(s.holidays).where(eq(s.holidays.day, date));
  if (holiday) throw new ApiError(422, "closed", `The space is closed on ${date}: ${holiday.reason}.`);
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  const [hours] = await q.select().from(s.openingHours).where(eq(s.openingHours.weekday, weekday));
  if (!hours || hours.closed || !hours.opensAt || !hours.closesAt) {
    throw new ApiError(422, "closed", `The space is closed on ${date}.`);
  }
  return { opensAt: new Date(`${date}T${hours.opensAt}${TZ}`), closesAt: new Date(`${date}T${hours.closesAt}${TZ}`) };
}

/** Subscription of this user that is usable for the whole period. Locked until the transaction ends, so its balance cannot be spent twice. */
export async function usableSubscription(q: Q, subscriptionId: string, userId: string, from: Date, to: Date) {
  const [sub] = await q.select().from(s.subscriptions).where(eq(s.subscriptions.id, subscriptionId)).for("update");
  if (!sub || sub.userId !== userId) throw new ApiError(404, "not_found", "Subscription not found.");
  if (!["active", "pending_payment"].includes(sub.status)) {
    throw new ApiError(422, "subscription_inactive", `The subscription is ${sub.status}.`);
  }
  if (sub.startsAt > from || sub.endsAt < to) {
    throw new ApiError(422, "outside_subscription", "The booking is outside the subscription period.");
  }
  return sub;
}

/** Minutes this user already holds in this room on that local day (active bookings only). */
export async function roomMinutesBookedOnDay(q: Q, userId: string, spaceId: string, dayStart: Date, dayEnd: Date, exceptId?: string) {
  const [row] = await q
    .select({
      minutes: sql<string>`coalesce(sum(extract(epoch from (${s.bookings.endsAt} - ${s.bookings.startsAt})) / 60), 0)`,
    })
    .from(s.bookings)
    .where(
      and(
        eq(s.bookings.userId, userId),
        eq(s.bookings.spaceId, spaceId),
        inArray(s.bookings.status, [...ACTIVE_BOOKING]),
        lt(s.bookings.startsAt, dayEnd),
        gt(s.bookings.endsAt, dayStart),
        exceptId ? sql`${s.bookings.id} <> ${exceptId}` : undefined,
      ),
    );
  return Number(row?.minutes ?? 0);
}

/** Room rules from the room row: slot, minimum, maximum, opening hours. Returns the length in minutes. */
export function checkRoomTimes(
  room: typeof s.spaces.$inferSelect,
  startsAt: Date,
  endsAt: Date,
  window: { opensAt: Date; closesAt: Date },
) {
  const slot = room.slotMinutes!;
  const minutes = Math.round((endsAt.getTime() - startsAt.getTime()) / 60000);
  if (startsAt < window.opensAt || endsAt > window.closesAt) {
    throw new ApiError(422, "outside_hours", "The booking must be inside opening hours.");
  }
  const fromOpening = Math.round((startsAt.getTime() - window.opensAt.getTime()) / 60000);
  if (fromOpening % slot !== 0 || minutes % slot !== 0) {
    throw new ApiError(422, "slot", `Room bookings are in steps of ${slot} minutes from opening time.`);
  }
  if (minutes < room.minMinutes! || minutes > room.maxMinutes!) {
    throw new ApiError(422, "length", `Room bookings last ${room.minMinutes} to ${room.maxMinutes} minutes.`);
  }
  return minutes;
}

/** What a paid payment counts: charges minus refunds, never the part that was turned into account credit. */
export const countedAmount = sql`(case when ${s.payments.kind} = 'charge' then 1 else -1 end) * (${s.payments.amount} - coalesce(${s.payments.creditedAmount}, 0))`;
/** Payments that pay for the booking itself: its own, and those of extensions that were paid in time. Print never counts. */
export const countsForBooking = sql`(${s.payments.purpose} = 'booking' OR (${s.payments.purpose} = 'extension'
  AND EXISTS (SELECT 1 FROM booking_extensions e WHERE e.id = "payments"."extension_id" AND e.status = 'paid')))`;

/** Paid charges minus refunds for a booking or a subscription. */
export async function amountPaid(q: Q, target: { bookingId?: string; subscriptionId?: string }) {
  const [row] = await q
    .select({ total: sql<string>`coalesce(sum(${countedAmount}), 0)` })
    .from(s.payments)
    .where(
      and(
        eq(s.payments.status, "paid"),
        target.bookingId
          ? and(eq(s.payments.bookingId, target.bookingId), countsForBooking)
          : and(eq(s.payments.subscriptionId, target.subscriptionId!), eq(s.payments.purpose, "subscription")),
      ),
    );
  return Math.round(Number(row?.total ?? 0) * 100) / 100;
}
