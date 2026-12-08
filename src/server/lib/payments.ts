// What is owed on a booking, plan or extension, what happens once it is paid, and paying from account credit.
import { and, desc, eq, sql } from "drizzle-orm";
import * as s from "@db/schema";
import { ApiError } from "./errors";
import { amountPaid } from "./rules";
import type { DpayProvider } from "./dpay";
import type { Db, Tx } from "../types";

type Q = Db | Tx;
export type PayTarget = { bookingId?: string; subscriptionId?: string; extensionId?: string };
export type Purpose = "booking" | "subscription" | "extension";

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The columns a payment response shows. */
export const paymentView = {
  id: s.payments.id, purpose: s.payments.purpose, method: s.payments.method, status: s.payments.status,
  amount: s.payments.amount, amountCharged: s.payments.amountCharged, bookingId: s.payments.bookingId,
  subscriptionId: s.payments.subscriptionId, extensionId: s.payments.extensionId, paidAt: s.payments.paidAt,
};

export const creditView = {
  id: s.creditEntries.id, amount: s.creditEntries.amount, reason: s.creditEntries.reason, bookingId: s.creditEntries.bookingId,
  subscriptionId: s.creditEntries.subscriptionId, paymentId: s.creditEntries.paymentId, payoutMethod: s.creditEntries.payoutMethod,
  reference: s.creditEntries.reference, createdBy: s.creditEntries.createdBy, createdAt: s.creditEntries.createdAt,
};

export async function creditBalance(q: Q, userId: string) {
  const [row] = await q.select({ total: sql<string>`coalesce(sum(${s.creditEntries.amount}), 0)` })
    .from(s.creditEntries).where(eq(s.creditEntries.userId, userId));
  return round2(Number(row?.total ?? 0));
}

export async function creditStatement(q: Q, userId: string) {
  const entries = await q.select(creditView).from(s.creditEntries).where(eq(s.creditEntries.userId, userId))
    .orderBy(desc(s.creditEntries.createdAt), desc(s.creditEntries.id)).limit(100);
  return { balance: await creditBalance(q, userId), entries };
}

export type Due = {
  purpose: Purpose; userId: string; amount: number;
  bookingId: string | null; subscriptionId: string | null; extensionId: string | null;
  /** For DPay: whether the booking was set to be paid online. */
  paymentMethod?: string;
};

/**
 * Locks the thing being paid for and returns what is still owed. Refuses anything that cannot be paid now:
 * not waiting for payment, past its pay-by time, or nothing left to pay.
 */
export async function lockDue(tx: Tx, target: PayTarget, now: Date): Promise<Due> {
  if (target.bookingId) {
    const [b] = await tx.select().from(s.bookings).where(eq(s.bookings.id, target.bookingId)).for("update");
    if (!b) throw new ApiError(404, "not_found", "Booking not found.");
    if (b.status !== "pending_payment") throw new ApiError(409, "wrong_state", `The booking is ${b.status}.`);
    if (b.payBy && b.payBy <= now) throw new ApiError(409, "hold_expired", "The time to pay for this booking has passed.");
    const amount = round2(b.price - (await amountPaid(tx, { bookingId: b.id })));
    if (amount <= 0) throw new ApiError(422, "nothing_due", "Nothing is left to pay.");
    return { purpose: "booking", userId: b.userId, amount, bookingId: b.id, subscriptionId: null, extensionId: null, paymentMethod: b.paymentMethod };
  }
  if (target.subscriptionId) {
    const [sub] = await tx.select().from(s.subscriptions).where(eq(s.subscriptions.id, target.subscriptionId)).for("update");
    if (!sub) throw new ApiError(404, "not_found", "Subscription not found.");
    if (sub.status !== "pending_payment") throw new ApiError(409, "wrong_state", `The subscription is ${sub.status}.`);
    if (sub.payBy && sub.payBy <= now) throw new ApiError(409, "hold_expired", "The time to pay for this subscription has passed.");
    const amount = round2(sub.pricePaid - (await amountPaid(tx, { subscriptionId: sub.id })));
    if (amount <= 0) throw new ApiError(422, "nothing_due", "Nothing is left to pay.");
    return { purpose: "subscription", userId: sub.userId, amount, bookingId: null, subscriptionId: sub.id, extensionId: null };
  }
  const [ext] = await tx.select().from(s.bookingExtensions).where(eq(s.bookingExtensions.id, target.extensionId!)).for("update");
  if (!ext) throw new ApiError(404, "not_found", "Extension not found.");
  if (ext.status !== "pending_payment") throw new ApiError(409, "wrong_state", `The extension is ${ext.status === "paid" ? "already paid" : ext.status}.`);
  if (ext.payBy <= now) throw new ApiError(409, "hold_expired", "The time to pay for this extension has passed.");
  const [b] = await tx.select({ userId: s.bookings.userId, status: s.bookings.status }).from(s.bookings)
    .where(eq(s.bookings.id, ext.bookingId)).for("update");
  if (b.status !== "confirmed" && b.status !== "checked_in") throw new ApiError(409, "wrong_state", `The booking is ${b.status}.`);
  return { purpose: "extension", userId: b.userId, amount: ext.price, bookingId: ext.bookingId, subscriptionId: null, extensionId: ext.id };
}

/** Whether the target can still take this payment (used when a DPay payment arrives late). */
export async function stillPayable(tx: Tx, p: { purpose: string; bookingId: string | null; subscriptionId: string | null; extensionId: string | null }) {
  if (p.purpose === "extension") {
    const [e] = await tx.select({ status: s.bookingExtensions.status }).from(s.bookingExtensions).where(eq(s.bookingExtensions.id, p.extensionId!)).for("update");
    return e?.status === "pending_payment";
  }
  if (p.purpose === "booking") {
    const [b] = await tx.select({ status: s.bookings.status }).from(s.bookings).where(eq(s.bookings.id, p.bookingId!)).for("update");
    return b?.status === "pending_payment";
  }
  const [sub] = await tx.select({ status: s.subscriptions.status }).from(s.subscriptions).where(eq(s.subscriptions.id, p.subscriptionId!)).for("update");
  return sub?.status === "pending_payment";
}

/** What a full payment does: confirms the booking, activates the plan, or makes the added time final. */
export async function applyPaid(tx: Tx, d: Pick<Due, "purpose" | "bookingId" | "subscriptionId" | "extensionId">, now: Date) {
  if (d.purpose === "booking") {
    await tx.update(s.bookings).set({ status: "confirmed", payBy: null }).where(eq(s.bookings.id, d.bookingId!));
  } else if (d.purpose === "subscription") {
    await tx.update(s.subscriptions).set({ status: "active" }).where(eq(s.subscriptions.id, d.subscriptionId!));
    // Seat days booked while the subscription was unpaid are now confirmed.
    await tx.update(s.bookings).set({ status: "confirmed" })
      .where(and(eq(s.bookings.subscriptionId, d.subscriptionId!), eq(s.bookings.status, "pending_payment")));
  } else {
    const [ext] = await tx.update(s.bookingExtensions).set({ status: "paid", paidAt: now })
      .where(eq(s.bookingExtensions.id, d.extensionId!)).returning();
    await tx.update(s.bookings).set({ price: sql`${s.bookings.price} + ${ext.price}` }).where(eq(s.bookings.id, ext.bookingId));
  }
}

/** A pending DPay checkout for a target that was just paid another way is dropped; if it completes later, it becomes credit. */
export async function supersedePendingDpay(tx: Tx, d: Pick<Due, "purpose" | "bookingId" | "subscriptionId" | "extensionId">, now: Date) {
  const target = d.purpose === "booking" ? eq(s.payments.bookingId, d.bookingId!)
    : d.purpose === "subscription" ? eq(s.payments.subscriptionId, d.subscriptionId!) : eq(s.payments.extensionId, d.extensionId!);
  await tx.update(s.payments).set({ status: "failed", supersededAt: now })
    .where(and(eq(s.payments.method, "dpay"), eq(s.payments.status, "pending"), eq(s.payments.purpose, d.purpose), target));
}

/** Takes credit for an amount: a credit payment row and the matching ledger debit. The trigger refuses a negative balance. */
export async function chargeCredit(
  tx: Tx,
  p: { userId: string; amount: number; purpose: Purpose | "print"; bookingId?: string | null; subscriptionId?: string | null; extensionId?: string | null; actorId: string },
  now: Date,
) {
  const balance = await creditBalance(tx, p.userId);
  if (balance < p.amount) {
    throw new ApiError(422, "insufficient_credit", `The credit balance is ${balance} LYD; ${p.amount} LYD is needed.`, { balance, due: p.amount });
  }
  const [payment] = await tx.insert(s.payments).values({
    kind: "charge", purpose: p.purpose, userId: p.userId, bookingId: p.bookingId ?? null, subscriptionId: p.subscriptionId ?? null,
    extensionId: p.extensionId ?? null, amount: p.amount, method: "credit", status: "paid", paidAt: now,
  }).returning();
  await tx.insert(s.creditEntries).values({
    userId: p.userId, amount: -p.amount, reason: "payment", paymentId: payment.id,
    bookingId: p.bookingId ?? null, subscriptionId: p.subscriptionId ?? null, createdBy: p.actorId,
  });
  return payment;
}

/** Adds a refund to the person's credit. */
export async function creditRefund(tx: Tx, p: { userId: string; amount: number; bookingId?: string; subscriptionId?: string; actorId: string | null }) {
  if (p.amount <= 0) return 0;
  await tx.insert(s.creditEntries).values({
    userId: p.userId, amount: p.amount, reason: "refund", bookingId: p.bookingId ?? null,
    subscriptionId: p.subscriptionId ?? null, createdBy: p.actorId,
  });
  return p.amount;
}

/**
 * What a target still needs, under a lock, without refusing: 0 when it can no longer take money
 * (cancelled, expired, already paid). Used when money has already arrived, so nothing may be thrown away.
 */
async function lockedDueOrZero(tx: Tx, p: { purpose: string; bookingId: string | null; subscriptionId: string | null; extensionId: string | null }) {
  if (p.purpose === "extension") {
    const [e] = await tx.select().from(s.bookingExtensions).where(eq(s.bookingExtensions.id, p.extensionId!)).for("update");
    if (e?.status !== "pending_payment") return 0;
    const [b] = await tx.select({ status: s.bookings.status }).from(s.bookings).where(eq(s.bookings.id, e.bookingId)).for("update");
    return b && (b.status === "confirmed" || b.status === "checked_in") ? e.price : 0;
  }
  if (p.purpose === "booking") {
    const [b] = await tx.select().from(s.bookings).where(eq(s.bookings.id, p.bookingId!)).for("update");
    if (b?.status !== "pending_payment") return 0;
    return Math.max(0, round2(b.price - (await amountPaid(tx, { bookingId: b.id }))));
  }
  if (p.purpose === "subscription") {
    const [sub] = await tx.select().from(s.subscriptions).where(eq(s.subscriptions.id, p.subscriptionId!)).for("update");
    if (sub?.status !== "pending_payment") return 0;
    return Math.max(0, round2(sub.pricePaid - (await amountPaid(tx, { subscriptionId: sub.id }))));
  }
  return 0;
}

async function creditLate(tx: Tx, p: { id: string; userId: string; bookingId: string | null; subscriptionId: string | null }, amount: number) {
  if (amount <= 0) return;
  await tx.insert(s.creditEntries).values({
    userId: p.userId, amount, reason: "late_payment", paymentId: p.id,
    bookingId: p.bookingId, subscriptionId: p.subscriptionId, createdBy: null,
  }).onConflictDoNothing();
}

/**
 * Brings one DPay payment in line with what DPay says (the webhook is only a hint; the session is always re-read).
 * Money that arrives is never lost: whatever the target can no longer take becomes account credit (Q9, R2).
 * Safe to run any number of times.
 */
export async function settleDpay(tx: Tx, dpay: DpayProvider, paymentId: string, now: Date) {
  const [p] = await tx.select().from(s.payments).where(eq(s.payments.id, paymentId)).for("update");
  if (!p || p.method !== "dpay" || !p.dpaySessionId) return;
  const open = p.status === "pending" || (p.status === "failed" && p.supersededAt && p.creditedAmount === null);
  if (!open) return;
  const session = await dpay.getSession(p.dpaySessionId);
  if (session.reference !== p.id) return; // not ours: ignore rather than trust it
  if (session.status === "pending") return;
  if (session.status !== "paid") {
    if (p.status === "pending") await tx.update(s.payments).set({ status: "failed" }).where(eq(s.payments.id, p.id));
    return;
  }

  const paidFields = { amountCharged: session.amountCharged ?? session.amount, paidAt: now };
  if (p.supersededAt) {
    // Paid another way meanwhile: this money is all credit.
    await tx.update(s.payments).set({ status: "paid", ...paidFields, creditedAmount: p.amount }).where(eq(s.payments.id, p.id));
    await creditLate(tx, p, p.amount);
    return;
  }
  if (session.amount < p.amount) {
    // DPay took less than asked: not a payment of this target. What it did take goes to credit.
    await tx.update(s.payments).set({ status: "failed", ...paidFields, creditedAmount: session.amount > 0 ? session.amount : null })
      .where(eq(s.payments.id, p.id));
    await creditLate(tx, p, round2(session.amount));
    return;
  }

  const due = await lockedDueOrZero(tx, p);
  if (due <= 0 || p.amount < due) {
    // Nothing (or not enough) is owed any more: the whole payment becomes credit and the target is left as it is.
    await tx.update(s.payments).set({ status: "paid", ...paidFields, creditedAmount: p.amount }).where(eq(s.payments.id, p.id));
    await creditLate(tx, p, p.amount);
    return;
  }
  const extra = round2(p.amount - due);
  await tx.update(s.payments).set({ status: "paid", ...paidFields, creditedAmount: extra > 0 ? extra : null }).where(eq(s.payments.id, p.id));
  await applyPaid(tx, { purpose: p.purpose as Purpose, bookingId: p.bookingId, subscriptionId: p.subscriptionId, extensionId: p.extensionId }, now);
  await creditLate(tx, p, extra);
}

/** Every DPay payment still pending, settled against DPay. Runs before unpaid holds expire, so a lost webhook never drops money (R12). */
export async function reconcileDpay(db: Db, dpay: DpayProvider, now: Date) {
  const pending = await db.select({ id: s.payments.id }).from(s.payments)
    .where(and(eq(s.payments.method, "dpay"), eq(s.payments.status, "pending")));
  let changed = 0;
  for (const { id } of pending) {
    try {
      const before = await db.transaction(async (tx) => {
        await settleDpay(tx, dpay, id, now);
        const [after] = await tx.select({ status: s.payments.status }).from(s.payments).where(eq(s.payments.id, id));
        return after.status;
      });
      if (before !== "pending") changed++;
    } catch (err) {
      console.error(`[reconcile-dpay] payment ${id}`, err);
    }
  }
  return changed;
}
