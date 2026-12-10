// Feature tests for docs/features-api.md. Each describe block starts from its own fresh database.
import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import * as s from "@db/schema";
import { NOW, setup } from "./harness";

type T = Awaited<ReturnType<typeof setup>>;
const WED = "2027-01-06";
const at = (time: string, day = WED) => `${day}T${time}:00+02:00`;
let receipt = 1000;

/** A room booking on R1 (50 LYD an hour) for a user. */
async function roomBooking(t: T, user: string, from: string, to: string, paymentMethod: "cash" | "online", day = WED) {
  const r = await t.call("POST", "/bookings", user, {
    kind: "room", spaceId: t.space("R1").id, startsAt: at(from, day), endsAt: at(to, day), attendees: 2, paymentMethod,
  });
  expect(r.status).toBe(201);
  return r.body.id as string;
}

async function payCash(t: T, target: { bookingId?: string; subscriptionId?: string }, amount: number) {
  const r = await t.call("POST", "/payments/cash", "reception", { ...target, amount, receiptNo: receipt++ });
  expect(r.status).toBe(201);
}

const dbError = (p: Promise<unknown>) => p.then(() => null, (e) => e as { cause?: { code?: string }; code?: string });
const pgCode = (e: { cause?: { code?: string }; code?: string } | null) => e?.cause?.code ?? e?.code;

describe("settings: the new manager-owned values", () => {
  let t: T;
  beforeAll(async () => { t = await setup(); });

  it("shows the defaults and lets the manager change them", async () => {
    const r = await t.call("GET", "/admin/settings", "manager");
    expect(r.body).toMatchObject({
      releaseSeats: false, passUnlockMin: 5, checkinEarlyMin: 0, offlineMaxAgeMin: null, strikeExpiryDays: null, subPayHoldMin: 15,
    });
    const u = await t.call("PATCH", "/admin/settings", "manager", { releaseSeats: true, subPayHoldMin: 1440, strikeExpiryDays: 180 });
    expect(u.status).toBe(200);
    expect(u.body).toMatchObject({ releaseSeats: true, subPayHoldMin: 1440, strikeExpiryDays: 180 });
  });

  it("uses the subscription pay-hold for unpaid plans", async () => {
    const r = await t.call("POST", "/subscriptions", "bob", { planId: t.plans.advanced.id, startDate: "2027-01-04", acceptContract: true });
    const [row] = await t.db.select().from(s.subscriptions).where(eq(s.subscriptions.id, r.body.id));
    expect(row.payBy!.getTime()).toBe(NOW.getTime() + 1440 * 60000);
  });
});

describe("F18 account credit", () => {
  let t: T;
  beforeAll(async () => {
    t = await setup();
    expect((await t.call("POST", "/shifts", "reception")).status).toBe(201);
  });

  it("puts the refund of a cancelled booking on the account credit", async () => {
    const id = await roomBooking(t, "alice", "10:00", "11:00", "cash");
    await payCash(t, { bookingId: id }, 50);
    const r = await t.call("PATCH", `/bookings/${id}`, "alice", { action: "cancel" });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ refundDue: 50, creditAdded: 50 });
    const credit = await t.call("GET", "/me/credit", "alice");
    expect(credit.body.balance).toBe(50);
    expect(credit.body.entries[0]).toMatchObject({ amount: 50, reason: "refund", bookingId: id });
  });

  it("pays an online booking from credit and confirms it", async () => {
    const id = await roomBooking(t, "alice", "12:00", "13:00", "online");
    const r = await t.call("POST", "/payments/credit", "alice", { bookingId: id });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ method: "credit", status: "paid", amount: 50, purpose: "booking" });
    const mine = (await t.call("GET", "/me/bookings", "alice")).body.find((b: { id: string }) => b.id === id);
    expect(mine).toMatchObject({ status: "confirmed", amountPaid: 50, payBy: null });
    expect((await t.call("GET", "/me/credit", "alice")).body.balance).toBe(0);
  });

  it("refuses to pay twice and refuses when the credit is too low", async () => {
    const id = await roomBooking(t, "alice", "14:00", "15:00", "online");
    const r = await t.call("POST", "/payments/credit", "alice", { bookingId: id });
    expect(r.status).toBe(422);
    expect(r.body.error).toMatchObject({ code: "insufficient_credit", details: { balance: 0, due: 50 } });
    const paid = (await t.call("GET", "/me/bookings", "alice")).body.find((b: { id: string; status: string }) => b.status === "confirmed");
    const again = await t.call("POST", "/payments/credit", "alice", { bookingId: paid.id });
    expect(again.status).toBe(409);
  });

  it("lets nobody else pay with my credit, but reception may pay for me", async () => {
    const id = await roomBooking(t, "bob", "16:00", "17:00", "online");
    expect((await t.call("POST", "/payments/credit", "carol", { bookingId: id })).status).toBe(404);
    const r = await t.call("POST", "/payments/credit", "reception", { bookingId: id });
    expect(r.status).toBe(422); // bob has no credit, but reception was allowed to try
    expect(r.body.error.code).toBe("insufficient_credit");
  });

  it("the database refuses a negative balance and any change to the ledger", async () => {
    const neg = await dbError(t.db.insert(s.creditEntries).values({
      userId: "carol", amount: -1, reason: "payout", payoutMethod: "bank", reference: "x", createdBy: "manager",
    }));
    expect(pgCode(neg)).toBe("23514");
    const [e] = await t.db.select().from(s.creditEntries).limit(1);
    expect(pgCode(await dbError(t.db.update(s.creditEntries).set({ amount: 999 }).where(eq(s.creditEntries.id, e.id))))).toBe("23001");
    expect(pgCode(await dbError(t.db.delete(s.creditEntries).where(eq(s.creditEntries.id, e.id))))).toBe("23001");
  });

  it("refunds a booking into credit only once", async () => {
    const [e] = await t.db.select().from(s.creditEntries).where(eq(s.creditEntries.reason, "refund")).limit(1);
    const dup = await dbError(t.db.insert(s.creditEntries).values({ userId: e.userId, amount: 1, reason: "refund", bookingId: e.bookingId }));
    expect(pgCode(dup)).toBe("23505");
  });

  it("activates a plan paid from credit and supersedes a pending DPay checkout", async () => {
    // Give carol credit through a refund.
    const b = await roomBooking(t, "carol", "18:00", "20:00", "cash");
    await payCash(t, { bookingId: b }, 100);
    await t.call("PATCH", `/bookings/${b}`, "carol", { action: "cancel" });
    const daily = await t.call("POST", "/subscriptions", "carol", { planId: t.plans.daily.id, startDate: WED, acceptContract: true });
    await t.db.insert(s.payments).values({
      kind: "charge", purpose: "subscription", userId: "carol", subscriptionId: daily.body.id, amount: 50, method: "dpay",
      status: "pending", dpaySessionId: "stub_pending_1",
    });
    const r = await t.call("POST", "/payments/credit", "carol", { subscriptionId: daily.body.id });
    expect(r.status).toBe(201);
    const [sub] = await t.db.select().from(s.subscriptions).where(eq(s.subscriptions.id, daily.body.id));
    expect(sub.status).toBe("active");
    const [dpay] = await t.db.select().from(s.payments).where(eq(s.payments.dpaySessionId, "stub_pending_1"));
    expect(dpay.status).toBe("failed");
    expect(dpay.supersededAt).not.toBeNull();
    expect((await t.call("GET", "/me/credit", "carol")).body.balance).toBe(50);
  });

  it("lets a suspended member pay from credit but not book", async () => {
    const id = await roomBooking(t, "carol", "10:00", "11:00", "online", "2027-01-07");
    await t.db.update(s.user).set({ status: "suspended", suspendedUntil: new Date(NOW.getTime() + 86_400_000) }).where(eq(s.user.id, "carol"));
    expect((await t.call("POST", "/payments/credit", "carol", { bookingId: id })).status).toBe(201);
    expect((await t.call("GET", "/me/credit", "carol")).status).toBe(200);
    expect((await t.call("GET", "/me/bookings", "carol")).status).toBe(403);
    await t.db.update(s.user).set({ status: "active", suspendedUntil: null }).where(eq(s.user.id, "carol"));
  });

  it("pays credit out in cash from the manager's shift and takes it off the expected cash", async () => {
    // alice: +50 refund, -50 paid → 0. Give her 50 more.
    const id = await roomBooking(t, "alice", "10:00", "11:00", "cash", "2027-01-09"); // Saturday: open, and over 48 h ahead
    await payCash(t, { bookingId: id }, 50);
    await t.call("PATCH", `/bookings/${id}`, "alice", { action: "cancel" });
    expect((await t.call("POST", "/admin/users/alice/credit/payout", "manager", { amount: 20, method: "cash" })).body.error.code).toBe("no_open_shift");
    expect((await t.call("POST", "/admin/users/alice/credit/payout", "reception", { amount: 20, method: "cash" })).status).toBe(403);
    const shift = await t.call("POST", "/shifts", "manager");
    const r = await t.call("POST", "/admin/users/alice/credit/payout", "manager", { amount: 20, method: "cash" });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ amount: -20, reason: "payout", payoutMethod: "cash" });
    expect((await t.call("POST", "/admin/users/alice/credit/payout", "manager", { amount: 31, method: "bank", reference: "TRX1" })).body.error.code)
      .toBe("insufficient_credit");
    expect((await t.call("POST", "/admin/users/alice/credit/payout", "manager", { amount: 30, method: "bank" })).status).toBe(422);
    expect((await t.call("POST", "/admin/users/alice/credit/payout", "manager", { amount: 30, method: "bank", reference: "TRX1" })).status).toBe(201);
    expect((await t.call("GET", "/admin/users/alice/credit", "reception")).body.balance).toBe(0);
    const closed = await t.call("POST", `/shifts/${shift.body.id}/close`, "manager", { countedCash: 0 });
    expect(closed.body).toMatchObject({ expectedCash: -20, difference: 20 });
  });
});

describe("R1 money is never counted twice", () => {
  let t: T;
  beforeAll(async () => { t = await setup(); });

  it("does not count a payment turned into credit, nor a print payment, toward its target", async () => {
    const sub = await t.call("POST", "/subscriptions", "bob", { planId: t.plans.daily.id, startDate: WED, acceptContract: true });
    await t.db.insert(s.payments).values([
      { kind: "charge", purpose: "print", userId: "bob", subscriptionId: sub.body.id, amount: 5, method: "credit", status: "paid", paidAt: NOW },
      { kind: "charge", purpose: "subscription", userId: "bob", subscriptionId: sub.body.id, amount: 50, method: "dpay", status: "paid",
        dpaySessionId: "s1", paidAt: NOW, creditedAmount: 50 },
    ]);
    await t.call("POST", "/shifts", "reception");
    // Still 50 due: neither row counts.
    const r = await t.call("POST", "/payments/cash", "reception", { subscriptionId: sub.body.id, amount: 50, receiptNo: 1 });
    expect(r.status).toBe(201);
    const rows = await t.db.execute(sql`SELECT count(*)::int AS n FROM payments WHERE subscription_id = ${sub.body.id}`);
    expect((rows as unknown as { rows: { n: number }[] }).rows[0].n).toBe(3);
    const [p] = await t.db.select().from(s.payments).where(and(eq(s.payments.subscriptionId, sub.body.id), eq(s.payments.method, "cash")));
    expect(p.amount).toBe(50);
  });
});
