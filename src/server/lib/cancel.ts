// Cancelling a booking: used by the owner, reception and the suspension rule.
import { and, desc, eq, isNull, lte } from "drizzle-orm";
import * as s from "@db/schema";
import { creditRefund } from "./payments";
import { amountPaid, expireExtensions } from "./rules";
import type { Tx } from "../types";

/**
 * Cancels the booking, gives room minutes back if it had not started, and puts the refund the manager's tiers allow
 * on the person's account credit. Returns the refund.
 */
export async function cancelBooking(
  tx: Tx,
  b: typeof s.bookings.$inferSelect,
  o: { now: Date; reason: string | null; changedBy: string | null; actorId: string | null },
) {
  const started = o.now >= b.startsAt;
  await expireExtensions(tx, o.now, b.id);
  await tx.update(s.bookings).set({ status: "cancelled", cancelReason: o.reason, changedBy: o.changedBy }).where(eq(s.bookings.id, b.id));
  // Minutes come back only if the room was not used. The entry stays, marked as reversed.
  if (b.paymentMethod === "included" && !started) {
    await tx.update(s.usageEntries).set({ reversedAt: o.now })
      .where(and(eq(s.usageEntries.bookingId, b.id), isNull(s.usageEntries.reversedAt)));
  }
  const paid = await amountPaid(tx, { bookingId: b.id });
  const hoursBefore = Math.max(0, Math.floor((b.startsAt.getTime() - o.now.getTime()) / 3_600_000));
  const [tier] = await tx.select().from(s.refundTiers)
    .where(and(eq(s.refundTiers.bookingKind, b.kind), lte(s.refundTiers.minHoursBefore, hoursBefore)))
    .orderBy(desc(s.refundTiers.minHoursBefore)).limit(1);
  const refundDue = Math.round(paid * (tier?.refundPercent ?? 0)) / 100;
  // The refund goes to account credit; the manager can pay it out in cash or by bank instead.
  const creditAdded = await creditRefund(tx, { userId: b.userId, amount: refundDue, bookingId: b.id, actorId: o.actorId });
  return { refundDue, creditAdded };
}
