// Scheduled jobs. Each is a plain function (db, now) => rows changed, so tests call them with a fixed clock.
// The pg-boss wiring is in ./index.ts; every job runs every minute because closing times are manager-owned and differ by day.
import { and, eq, gt, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import * as s from "@db/schema";
import { ApiError } from "../lib/errors";
import { expireExtensions, expireUnpaid, localDate, openingWindow } from "../lib/rules";
import { withActor } from "../lib/tx";
import type { Db, Tx } from "../types";

/** F2: unpaid bookings, subscriptions and extensions past their pay-by stop holding places. */
export async function expireUnpaidJob(db: Db, now: Date) {
  return withActor(db, null, (tx) => expireUnpaid(tx, now));
}

/**
 * F1: a confirmed booking nobody checked in to is released `release_after_min` after its start. The money is kept
 * (no refund, no credit) and the restore window applies. Seat days only when the manager turned `release_seats` on.
 * Never released: a booking restored once (R3), or one whose owner is inside right now (R4).
 */
export async function releaseNoShows(db: Db, now: Date) {
  return withActor(db, null, async (tx) => {
    const [settings] = await tx.select().from(s.settings);
    if (!settings) return 0;
    const due = await tx.select({ id: s.bookings.id }).from(s.bookings).where(and(
      eq(s.bookings.status, "confirmed"),
      settings.releaseSeats ? inArray(s.bookings.kind, ["room", "seat"]) : eq(s.bookings.kind, "room"),
      lte(s.bookings.startsAt, new Date(now.getTime() - settings.releaseAfterMin * 60_000)),
      gt(s.bookings.endsAt, now),
      isNull(s.bookings.restoredAt),
      sql`NOT EXISTS (SELECT 1 FROM visits v WHERE v.user_id = "bookings"."user_id" AND v.checkout_at IS NULL)`,
    )).for("update", { skipLocked: true });
    for (const b of due) {
      await expireExtensions(tx, now, b.id); // R13: an unpaid extension goes with it
      await tx.update(s.bookings).set({ status: "released", releasedAt: now }).where(eq(s.bookings.id, b.id));
    }
    return due.length;
  });
}

/** When a visit that started at `checkinAt` ends automatically: that day's closing time, or the check-in itself on a closed day. */
async function autoCheckoutAt(tx: Tx, checkinAt: Date) {
  try {
    const { closesAt } = await openingWindow(tx, localDate(checkinAt));
    return closesAt > checkinAt ? closesAt : checkinAt;
  } catch (err) {
    if (err instanceof ApiError && err.code === "closed") return checkinAt;
    throw err;
  }
}

/** F3: open visits close at their day's closing time; checked-in bookings that have ended become completed. */
export async function autoCheckout(db: Db, now: Date) {
  return withActor(db, null, async (tx) => {
    const open = await tx.select({ id: s.visits.id, checkinAt: s.visits.checkinAt }).from(s.visits)
      .where(and(isNull(s.visits.checkoutAt), lte(s.visits.checkinAt, now)));
    let changed = 0;
    for (const v of open) {
      const at = await autoCheckoutAt(tx, v.checkinAt);
      if (at > now) continue;
      await tx.update(s.visits).set({ checkoutAt: at, checkoutType: "auto" })
        .where(and(eq(s.visits.id, v.id), isNull(s.visits.checkoutAt)));
      changed++;
    }
    const done = await tx.update(s.bookings).set({ status: "completed" })
      .where(and(eq(s.bookings.status, "checked_in"), lte(s.bookings.endsAt, now)))
      .returning({ id: s.bookings.id });
    return changed + done.length;
  });
}

/** Closes this user's visits left open from a day that has already closed (the auto-checkout rule, used as a safety net). */
export async function closeStaleVisits(tx: Tx, userId: string, now: Date) {
  const open = await tx.select({ id: s.visits.id, checkinAt: s.visits.checkinAt }).from(s.visits)
    .where(and(eq(s.visits.userId, userId), isNull(s.visits.checkoutAt)));
  for (const v of open) {
    const at = await autoCheckoutAt(tx, v.checkinAt);
    // From an earlier day, or today's closing time has already passed.
    const stale = localDate(v.checkinAt) !== localDate(now) || (at > v.checkinAt && at <= now);
    if (stale) await tx.update(s.visits).set({ checkoutAt: at, checkoutType: "auto" }).where(eq(s.visits.id, v.id));
  }
}

/** F4: a suspension whose end has passed is lifted. Bookings it cancelled are not restored. */
export async function clearSuspensions(db: Db, now: Date) {
  return withActor(db, null, async (tx) => {
    const lifted = await tx.update(s.user).set({ status: "active", suspendedUntil: null })
      .where(and(eq(s.user.status, "suspended"), isNotNull(s.user.suspendedUntil), lte(s.user.suspendedUntil, now)))
      .returning({ id: s.user.id });
    return lifted.length;
  });
}

export type Job = (db: Db, now: Date) => Promise<number>;

/** In run order. The worker puts "reconcile-dpay" first when DPay is configured (R12). */
export const jobs: Record<string, Job> = {
  "expire-unpaid": expireUnpaidJob,
  "release-no-shows": releaseNoShows,
  "auto-checkout": autoCheckout,
  "clear-suspensions": clearSuspensions,
};
