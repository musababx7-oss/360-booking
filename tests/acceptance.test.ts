// Black-box acceptance tests for the agreed fix list (P0-1 … P2).
// Behaviour is checked through the HTTP API and the database state, never by calling route code directly.
// Direct DB writes are used only to set up a state the API cannot reach today (time passing, a release job, a
// suspension), and to prove that a database constraint exists.
import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as s from "@db/schema";
import { NOW, setup } from "./harness";

type T = Awaited<ReturnType<typeof setup>>;

// Better Auth (sign-up) reads @db/client; point it at a PGlite database instead of a real server.
const authDb = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@db/client", () => ({ db: authDb.db, pool: null }));

// ---------- helpers ----------
const TUE = "2027-01-05";
const WED = "2027-01-06";
const THU = "2027-01-07";
const SAT = "2027-01-09";
const SUN = "2027-01-10";
const at = (day: string, time: string) => `${day}T${time}:00+02:00`;
const iso = (x: string) => new Date(x).toISOString();
const MIN = 60_000;

let counter = 0;
const uniq = () => ++counter;
const nextReceipt = () => 50_000 + uniq();

/** A subscriber with email and phone verified (P1-10), unless overridden. */
async function mkUser(t: T, extra: Partial<typeof s.user.$inferInsert> = {}) {
  const id = `u${uniq()}`;
  await t.db.insert(s.user).values({
    id, name: id, email: `${id}@acceptance.test`, emailVerified: true,
    phoneNumber: `+2189100${String(counter).padStart(5, "0")}`, phoneNumberVerified: true, ...extra,
  });
  return id;
}

/** Staff user of its own, so each shift test has a clean shift. */
const mkStaff = (t: T, role: "reception" | "manager" = "reception") => mkUser(t, { role });

/** A room with manager-chosen rules, created through the admin API. */
async function mkRoom(t: T, rules: Record<string, number> = {}) {
  const r = await t.call("POST", "/admin/spaces", "manager", {
    kind: "room", name: `AR${uniq()}`, capacity: 10, slotMinutes: 60, minMinutes: 60, maxMinutes: 180,
    dailyCapMinutes: 240, hourlyPrice: 40, ...rules,
  });
  if (r.status !== 201) throw new Error(`setup: room not created ${JSON.stringify(r.body)}`);
  return r.body.id as string;
}

async function mkSpace(t: T, kind: "seat" | "desk") {
  const r = await t.call("POST", "/admin/spaces", "manager", { kind, name: `A${kind}${uniq()}` });
  if (r.status !== 201) throw new Error(`setup: ${kind} not created ${JSON.stringify(r.body)}`);
  return r.body.id as string;
}

async function mkPlan(t: T, fields: Record<string, unknown> = {}) {
  const r = await t.call("POST", "/admin/plans", "manager", { name: `AP${uniq()}`, kind: "monthly", price: 100, durationDays: 30, ...fields });
  if (r.status !== 201) throw new Error(`setup: plan not created ${JSON.stringify(r.body)}`);
  return r.body.id as string;
}

/** An already-paid subscription row (set up in the DB so tests of other items don't depend on buying). */
async function activeSub(t: T, userId: string, extra: Partial<typeof s.subscriptions.$inferInsert> = {}) {
  const startsAt = new Date("2027-01-04T00:00:00+02:00");
  const [row] = await t.db.insert(s.subscriptions).values({
    userId, planId: t.plans.advanced.id, startsAt, endsAt: new Date(startsAt.getTime() + 30 * 86_400_000),
    status: "active", pricePaid: 100, printPagesQuota: 0, roomMinutesQuota: 300, ...extra,
  }).returning();
  return row.id;
}

async function openShift(t: T, staff: string) {
  const r = await t.call("POST", "/shifts", staff);
  if (r.status !== 201 && r.status !== 409) throw new Error(`setup: shift not opened ${JSON.stringify(r.body)}`);
  if (r.status === 201) return r.body.id as string;
  const [sh] = await t.db.select().from(s.shifts).where(and(eq(s.shifts.staffId, staff), sql`${s.shifts.closedAt} IS NULL`));
  return sh.id;
}

function roomBody(spaceId: string, day: string, from: string, to: string, paymentMethod: string, subscriptionId?: string) {
  return { kind: "room", spaceId, startsAt: at(day, from), endsAt: at(day, to), attendees: 2, paymentMethod, ...(subscriptionId ? { subscriptionId } : {}) };
}

async function book(t: T, user: string, b: ReturnType<typeof roomBody>, actor = user) {
  const r = await t.call("POST", "/bookings", actor, actor === user ? b : { ...b, userId: user });
  if (r.status !== 201) throw new Error(`setup: booking refused ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.id as string;
}

async function payCash(t: T, staff: string, target: { bookingId?: string; subscriptionId?: string }, amount: number) {
  const r = await t.call("POST", "/payments/cash", staff, { ...target, amount, receiptNo: nextReceipt() });
  if (r.status !== 201) throw new Error(`setup: cash refused ${JSON.stringify(r.body)}`);
}

const dbBooking = async (t: T, id: string) => (await t.db.select().from(s.bookings).where(eq(s.bookings.id, id)))[0];
const dbPayments = (t: T, bookingId: string) => t.db.select().from(s.payments).where(eq(s.payments.bookingId, bookingId));
const dbUsage = (t: T, bookingId: string) => t.db.select().from(s.usageEntries).where(eq(s.usageEntries.bookingId, bookingId));
const usageSum = async (t: T, bookingId: string) => (await dbUsage(t, bookingId)).reduce((n, u) => n + u.quantity, 0);
async function apiBooking(t: T, user: string, id: string) {
  const r = await t.call("GET", "/me/bookings", user);
  return r.body.find((b: { id: string }) => b.id === id);
}
/** SQLSTATE of a (Drizzle-wrapped) Postgres error. */
function pgCode(err: unknown): string | undefined {
  let e = err as { code?: unknown; cause?: unknown } | undefined;
  for (let i = 0; e && i < 5; i++, e = e.cause as typeof e) if (typeof e.code === "string" && /^[0-9A-Z]{5}$/.test(e.code)) return e.code;
  return undefined;
}
const is4xx =(status: number) => status >= 400 && status < 500;

/** A booking whose start has already come (the API refuses to create one in the past). */
async function startedBooking(t: T, userId: string, spaceId: string, startsAt: Date) {
  const [b] = await t.db.insert(s.bookings).values({
    kind: "room", spaceId, userId, startsAt, endsAt: new Date(startsAt.getTime() + 60 * MIN), attendees: 2,
    status: "confirmed", paymentMethod: "cash", price: 40,
  }).returning();
  return b.id;
}

/** What the release job does to a no-show. */
const release = (t: T, id: string, minutesAgo = 5) =>
  t.db.update(s.bookings).set({ status: "released", releasedAt: new Date(NOW.getTime() - minutesAgo * MIN) }).where(eq(s.bookings.id, id));

const setPayBy = (t: T, subId: string, when: Date) =>
  t.db.execute(sql`UPDATE subscriptions SET pay_by = ${when.toISOString()}::timestamptz WHERE id = ${subId}`);

// =====================================================================
describe("P0-1 extending a room booking", () => {
  let t: T;
  let rec: string;
  beforeAll(async () => {
    t = await setup();
    rec = await mkStaff(t);
    await openShift(t, rec);
  });

  async function paidCashBooking(day: string) {
    const u = await mkUser(t);
    const room = await mkRoom(t, { hourlyPrice: 40 });
    const id = await book(t, u, roomBody(room, day, "10:00", "11:00", "cash"));
    await payCash(t, rec, { bookingId: id }, 40);
    return { u, id };
  }

  it("[P0-1] cash extend with the exact difference, a receipt and an open shift succeeds with one payment row", async () => {
    const { u, id } = await paidCashBooking(TUE);
    const r = await t.call("PATCH", `/bookings/${id}`, rec, { action: "extend", endsAt: at(TUE, "12:00"), amount: 40, receiptNo: nextReceipt() });
    expect(r.status).toBe(200);
    expect(r.body.booking.endsAt).toBe(iso(at(TUE, "12:00")));
    const pays = await dbPayments(t, id);
    expect(pays).toHaveLength(2); // the original payment + exactly one for the extension
    expect(pays.map((p) => p.amount).sort()).toEqual([40, 40]);
    const extra = pays.find((p) => p.receiptNo !== pays[0].receiptNo) ?? pays[1];
    expect(extra.method).toBe("cash");
    expect(extra.shiftId).not.toBeNull();
    const b = await apiBooking(t, u, id);
    expect(b.amountDue).toBe(80);
    expect(b.amountPaid).toBe(80);
    expect(b.status).toBe("confirmed");
  });

  it("[P0-1] cash extend with the wrong amount is refused and the booking keeps its old end", async () => {
    const { id } = await paidCashBooking(WED);
    for (const amount of [39, 41]) {
      const r = await t.call("PATCH", `/bookings/${id}`, rec, { action: "extend", endsAt: at(WED, "12:00"), amount, receiptNo: nextReceipt() });
      expect(is4xx(r.status)).toBe(true);
    }
    expect((await dbBooking(t, id)).endsAt.toISOString()).toBe(iso(at(WED, "11:00")));
    expect(await dbPayments(t, id)).toHaveLength(1);
  });

  it("[P0-1] cash extend without payment or receiptNo is refused and the booking keeps its old end", async () => {
    const { id } = await paidCashBooking(THU);
    const noPay = await t.call("PATCH", `/bookings/${id}`, rec, { action: "extend", endsAt: at(THU, "12:00") });
    expect(is4xx(noPay.status)).toBe(true);
    const noReceipt = await t.call("PATCH", `/bookings/${id}`, rec, { action: "extend", endsAt: at(THU, "12:00"), amount: 40 });
    expect(is4xx(noReceipt.status)).toBe(true);
    expect((await dbBooking(t, id)).endsAt.toISOString()).toBe(iso(at(THU, "11:00")));
    expect(await dbPayments(t, id)).toHaveLength(1);
  });

  it("[P0-1] cash extend by staff without an open shift is refused and the booking keeps its old end", async () => {
    const { id } = await paidCashBooking(SAT);
    const noShift = await mkStaff(t); // never opens a shift
    const r = await t.call("PATCH", `/bookings/${id}`, noShift, { action: "extend", endsAt: at(SAT, "12:00"), amount: 40, receiptNo: nextReceipt() });
    expect(is4xx(r.status)).toBe(true);
    expect((await dbBooking(t, id)).endsAt.toISOString()).toBe(iso(at(SAT, "11:00")));
    expect(await dbPayments(t, id)).toHaveLength(1);
  });

  it("[P0-1] extending an online-paid booking is refused with 422 until DPay top-up exists", async () => {
    const u = await mkUser(t);
    const room = await mkRoom(t);
    const id = await book(t, u, roomBody(room, TUE, "14:00", "15:00", "online"));
    const r = await t.call("PATCH", `/bookings/${id}`, rec, { action: "extend", endsAt: at(TUE, "16:00"), amount: 40, receiptNo: nextReceipt() });
    expect(r.status).toBe(422);
    expect((await dbBooking(t, id)).endsAt.toISOString()).toBe(iso(at(TUE, "15:00")));
  });

  it("[P0-1] extending an included booking deducts the extra minutes", async () => {
    const u = await mkUser(t);
    const sub = await activeSub(t, u, { roomMinutesQuota: 300 });
    const room = await mkRoom(t);
    const id = await book(t, u, roomBody(room, TUE, "10:00", "11:00", "included", sub));
    const r = await t.call("PATCH", `/bookings/${id}`, rec, { action: "extend", endsAt: at(TUE, "12:00") });
    expect(r.status).toBe(200);
    expect(await usageSum(t, id)).toBe(120);
    expect(await dbPayments(t, id)).toHaveLength(0);
  });

  it("[P0-1] extending an included booking past the balance is refused and adds no usage", async () => {
    const u = await mkUser(t);
    const sub = await activeSub(t, u, { roomMinutesQuota: 90 });
    const room = await mkRoom(t, { slotMinutes: 30, minMinutes: 30 });
    const id = await book(t, u, roomBody(room, TUE, "10:00", "11:00", "included", sub));
    const r = await t.call("PATCH", `/bookings/${id}`, rec, { action: "extend", endsAt: at(TUE, "12:00") });
    expect(r.status).toBe(422);
    expect(await usageSum(t, id)).toBe(60);
    expect((await dbBooking(t, id)).endsAt.toISOString()).toBe(iso(at(TUE, "11:00")));
  });
});

// =====================================================================
describe("P0-2 a booking keeps the price it was quoted", () => {
  let t: T;
  let rec: string;
  beforeAll(async () => {
    t = await setup();
    rec = await mkStaff(t);
    await openShift(t, rec);
  });

  const setPrice = async (room: string, hourlyPrice: number) =>
    expect((await t.call("PATCH", `/admin/spaces/${room}`, "manager", { hourlyPrice })).status).toBe(200);

  it("[P0-2] a later room price change does not change amountDue of an existing booking", async () => {
    const u = await mkUser(t);
    const room = await mkRoom(t, { hourlyPrice: 40 });
    const id = await book(t, u, roomBody(room, TUE, "10:00", "12:00", "cash"));
    expect((await apiBooking(t, u, id)).amountDue).toBe(80);
    await setPrice(room, 90);
    expect((await apiBooking(t, u, id)).amountDue).toBe(80);
  });

  it("[P0-2] cash of the originally quoted price is accepted after a price change", async () => {
    const u = await mkUser(t);
    const room = await mkRoom(t, { hourlyPrice: 40 });
    const id = await book(t, u, roomBody(room, WED, "10:00", "11:00", "cash"));
    await setPrice(room, 90);
    const wrong = await t.call("POST", "/payments/cash", rec, { bookingId: id, amount: 90, receiptNo: nextReceipt() });
    expect(wrong.status).toBe(422);
    const r = await t.call("POST", "/payments/cash", rec, { bookingId: id, amount: 40, receiptNo: nextReceipt() });
    expect(r.status).toBe(201);
    expect((await dbBooking(t, id)).status).toBe("confirmed");
  });

  it("[P0-2] restoring a paid booking after a price rise keeps it confirmed", async () => {
    const u = await mkUser(t);
    const room = await mkRoom(t, { hourlyPrice: 40 });
    const id = await book(t, u, roomBody(room, THU, "10:00", "11:00", "cash"));
    await payCash(t, rec, { bookingId: id }, 40);
    await setPrice(room, 90);
    await release(t, id);
    const r = await t.call("PATCH", `/bookings/${id}`, u, { action: "restore" });
    expect(r.status).toBe(200);
    expect(r.body.booking.status).toBe("confirmed");
    expect(r.body.booking.amountDue).toBe(40);
  });

  it("[P0-2] extend updates the stored price to cover the new length", async () => {
    const u = await mkUser(t);
    const room = await mkRoom(t, { hourlyPrice: 40 });
    const id = await book(t, u, roomBody(room, SAT, "10:00", "11:00", "cash"));
    await payCash(t, rec, { bookingId: id }, 40);
    const r = await t.call("PATCH", `/bookings/${id}`, rec, { action: "extend", endsAt: at(SAT, "12:00"), amount: 40, receiptNo: nextReceipt() });
    expect(r.status).toBe(200);
    const b = await apiBooking(t, u, id);
    expect(b.amountDue).toBe(80);
    expect(b.amountPaid).toBe(80);
  });

  it("[P0-2] extend after a price change leaves the booking fully paid at its new stored price", async () => {
    const u = await mkUser(t);
    const room = await mkRoom(t, { hourlyPrice: 40 });
    const id = await book(t, u, roomBody(room, SUN, "10:00", "11:00", "cash"));
    await payCash(t, rec, { bookingId: id }, 40);
    await setPrice(room, 90);
    // The spec does not fix which hourly rate the added hour uses; accept either, then check the books balance.
    let ok = false;
    for (const amount of [40, 90]) {
      const r = await t.call("PATCH", `/bookings/${id}`, rec, { action: "extend", endsAt: at(SUN, "12:00"), amount, receiptNo: nextReceipt() });
      if (r.status === 200) { ok = true; break; }
    }
    expect(ok).toBe(true);
    const b = await apiBooking(t, u, id);
    expect(b.amountDue).toBeGreaterThan(40);
    expect(b.amountPaid).toBe(b.amountDue);
    expect(await dbPayments(t, id)).toHaveLength(2);
  });
});

// =====================================================================
describe("P0-3 cancelling", () => {
  let t: T;
  let rec: string;
  beforeAll(async () => {
    t = await setup();
    rec = await mkStaff(t);
  });

  it("[P0-3] the owner cannot cancel once now >= startsAt (boundary: start == now)", async () => {
    const u = await mkUser(t);
    for (const startsAt of [NOW, new Date(NOW.getTime() - 30 * MIN)]) {
      const id = await startedBooking(t, u, await mkRoom(t), startsAt);
      const r = await t.call("PATCH", `/bookings/${id}`, u, { action: "cancel" });
      expect(is4xx(r.status)).toBe(true);
      expect((await dbBooking(t, id)).status).toBe("confirmed");
    }
  });

  it("[P0-3] staff can cancel a started booking with a reason", async () => {
    const u = await mkUser(t);
    const room = await mkRoom(t);
    const id = await startedBooking(t, u, room, NOW);
    const r = await t.call("PATCH", `/bookings/${id}`, rec, { action: "cancel", reason: "Customer left early" });
    expect(r.status).toBe(200);
    expect((await dbBooking(t, id)).status).toBe("cancelled");
  });

  it("[P0-3] staff cancelling a started booking without a reason is refused", async () => {
    const u = await mkUser(t);
    const room = await mkRoom(t);
    const id = await startedBooking(t, u, room, NOW);
    const r = await t.call("PATCH", `/bookings/${id}`, rec, { action: "cancel" });
    expect(is4xx(r.status)).toBe(true);
    expect((await dbBooking(t, id)).status).toBe("confirmed");
  });

  it("[P0-3] a valid cancel gives room minutes back, keeps the usage history, and the balance is right after", async () => {
    const u = await mkUser(t);
    const sub = await activeSub(t, u, { roomMinutesQuota: 120 });
    const room = await mkRoom(t);
    const id = await book(t, u, roomBody(room, TUE, "10:00", "12:00", "included", sub));
    expect(await dbUsage(t, id)).toHaveLength(1);

    const r = await t.call("PATCH", `/bookings/${id}`, u, { action: "cancel" });
    expect(r.status).toBe(200);
    // History kept: the usage row(s) for the booking are still there (marked reversed, not deleted).
    expect((await dbUsage(t, id)).length).toBeGreaterThanOrEqual(1);

    // The full 120 minutes are usable again …
    const again = await t.call("POST", "/bookings", u, roomBody(room, WED, "10:00", "12:00", "included", sub));
    expect(again.status).toBe(201);
    // … and not more than that.
    const over = await t.call("POST", "/bookings", u, roomBody(room, THU, "10:00", "11:00", "included", sub));
    expect(over.status).toBe(422);
    expect(over.body.error.code).toBe("insufficient_balance");
  });
});

// =====================================================================
describe("P0-4 unpaid subscriptions expire", () => {
  let t: T;
  let deskPlan: string;
  beforeAll(async () => {
    t = await setup();
    deskPlan = await mkPlan(t, { deskAddonPrice: 20 });
  });

  it("[P0-4] an unpaid subscription has a pay_by", async () => {
    const u = await mkUser(t);
    const r = await t.call("POST", "/subscriptions", u, { planId: t.plans.daily.id, startDate: TUE, acceptContract: true });
    expect(r.status).toBe(201);
    const rows = await t.db.execute(sql`SELECT pay_by FROM subscriptions WHERE id = ${r.body.id}`);
    const row = (rows as unknown as { rows: { pay_by: unknown }[] }).rows[0];
    expect(row.pay_by).not.toBeNull();
  });

  it("[P0-4] an expired unpaid subscription no longer blocks its desk; a live one still does", async () => {
    const desk = await mkSpace(t, "desk");
    const a = await mkUser(t);
    const first = await t.call("POST", "/subscriptions", a, { planId: deskPlan, startDate: TUE, deskSpaceId: desk, acceptContract: true });
    expect(first.status).toBe(201);

    const b = await mkUser(t);
    const blocked = await t.call("POST", "/subscriptions", b, { planId: deskPlan, startDate: TUE, deskSpaceId: desk, acceptContract: true });
    expect(blocked.status).toBe(409); // still within pay_by

    await setPayBy(t, first.body.id, new Date(NOW.getTime() - MIN));
    const second = await t.call("POST", "/subscriptions", b, { planId: deskPlan, startDate: TUE, deskSpaceId: desk, acceptContract: true });
    expect(second.status).toBe(201);
    expect(second.body.deskSpaceId).toBe(desk);
  });

  it("[P0-4] an expired unpaid subscription no longer blocks its locker", async () => {
    const lockerPlan = await mkPlan(t, { includesLocker: true });
    const a = await mkUser(t);
    const first = await t.call("POST", "/subscriptions", a, { planId: lockerPlan, startDate: WED, acceptContract: true });
    expect(first.status).toBe(201);
    const locker = first.body.lockerId;
    expect(locker).not.toBeNull();
    await setPayBy(t, first.body.id, new Date(NOW.getTime() - MIN));
    const b = await mkUser(t);
    const second = await t.call("POST", "/subscriptions", b, { planId: lockerPlan, startDate: WED, acceptContract: true });
    expect(second.status).toBe(201);
    expect(second.body.lockerId).toBe(locker);
  });

  it("[P0-4] a user can hold at most one pending_payment subscription", async () => {
    const rec = await mkStaff(t);
    await openShift(t, rec);
    const u = await mkUser(t);
    const first = await t.call("POST", "/subscriptions", u, { planId: t.plans.daily.id, startDate: TUE, acceptContract: true });
    expect(first.status).toBe(201);
    const second = await t.call("POST", "/subscriptions", u, { planId: t.plans.daily.id, startDate: WED, acceptContract: true });
    expect(is4xx(second.status)).toBe(true);
    const viaReception = await t.call("POST", "/subscriptions", rec, { planId: t.plans.daily.id, startDate: WED, userId: u, acceptContract: true });
    expect(is4xx(viaReception.status)).toBe(true);
    const pending = await t.db.select().from(s.subscriptions)
      .where(and(eq(s.subscriptions.userId, u), eq(s.subscriptions.status, "pending_payment")));
    expect(pending).toHaveLength(1);

    await payCash(t, rec, { subscriptionId: first.body.id }, first.body.pricePaid);
    const afterPaying = await t.call("POST", "/subscriptions", u, { planId: t.plans.daily.id, startDate: WED, acceptContract: true });
    expect(afterPaying.status).toBe(201);
  });
});

// =====================================================================
describe("P0-5 suspensions that have ended", () => {
  let t: T;
  let rec: string;
  beforeAll(async () => {
    t = await setup();
    rec = await mkStaff(t);
  });

  const pastSuspended = () => mkUser(t, { status: "suspended", suspendedUntil: new Date(NOW.getTime() - 86_400_000) });
  const activeSuspended = () => mkUser(t, { status: "suspended", suspendedUntil: new Date(NOW.getTime() + 86_400_000) });

  it("[P0-5] a user whose suspension has ended can buy a subscription", async () => {
    const u = await pastSuspended();
    const r = await t.call("POST", "/subscriptions", u, { planId: t.plans.daily.id, startDate: TUE, acceptContract: true });
    expect(r.status).toBe(201);
  });

  it("[P0-5] a user whose suspension has ended can book a room and a seat", async () => {
    const u = await pastSuspended();
    const room = await mkRoom(t);
    const r = await t.call("POST", "/bookings", u, roomBody(room, TUE, "10:00", "11:00", "cash"));
    expect(r.status).toBe(201);
    const sub = await activeSub(t, u);
    const seat = await t.call("POST", "/bookings", u, { kind: "seat", date: WED, subscriptionId: sub });
    expect(seat.status).toBe(201);
  });

  it("[P0-5] reception can book a walk-in for a user whose suspension has ended", async () => {
    const u = await pastSuspended();
    const room = await mkRoom(t);
    const r = await t.call("POST", "/bookings", rec, { ...roomBody(room, TUE, "10:00", "11:00", "cash"), userId: u });
    expect(r.status).toBe(201);
    expect(r.body.source).toBe("walk_in");
  });

  it("[P0-5] an active suspension is still refused (self and walk-in)", async () => {
    const u = await activeSuspended();
    const room = await mkRoom(t);
    expect((await t.call("POST", "/subscriptions", u, { planId: t.plans.daily.id, startDate: TUE, acceptContract: true })).status).toBe(403);
    expect((await t.call("POST", "/bookings", u, roomBody(room, TUE, "10:00", "11:00", "cash"))).status).toBe(403);
    const walkIn = await t.call("POST", "/bookings", rec, { ...roomBody(room, TUE, "10:00", "11:00", "cash"), userId: u });
    expect(walkIn.status).toBe(403);
    const sold = await t.call("POST", "/subscriptions", rec, { planId: t.plans.daily.id, startDate: TUE, userId: u, acceptContract: true });
    expect(sold.status).toBe(403);
  });
});

// =====================================================================
describe("P0-6 extending on an unusable subscription", () => {
  let t: T;
  let rec: string;
  beforeAll(async () => {
    t = await setup();
    rec = await mkStaff(t);
  });

  for (const status of ["frozen", "cancelled", "expired"] as const) {
    it(`[P0-6] extending an included booking whose subscription is ${status} is refused and adds no usage`, async () => {
      const u = await mkUser(t);
      const sub = await activeSub(t, u, { roomMinutesQuota: 300 });
      const room = await mkRoom(t);
      const id = await book(t, u, roomBody(room, TUE, "10:00", "11:00", "included", sub));
      await t.db.update(s.subscriptions).set({ status }).where(eq(s.subscriptions.id, sub));
      const r = await t.call("PATCH", `/bookings/${id}`, rec, { action: "extend", endsAt: at(TUE, "12:00") });
      expect(is4xx(r.status)).toBe(true);
      expect(await usageSum(t, id)).toBe(60);
      expect((await dbBooking(t, id)).endsAt.toISOString()).toBe(iso(at(TUE, "11:00")));
    });
  }
});

// =====================================================================
describe("P1-7 races", () => {
  let t: T;
  beforeAll(async () => {
    t = await setup();
    await mkSpace(t, "seat");
    await mkSpace(t, "seat");
  });

  it("[P1-7] concurrent seat requests for the same user and day give exactly one seat", async () => {
    const u = await mkUser(t);
    const sub = await activeSub(t, u);
    const req = { kind: "seat", date: WED, subscriptionId: sub };
    const results = await Promise.all([1, 2, 3].map(() => t.call("POST", "/bookings", u, req)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    const held = await t.db.select().from(s.bookings)
      .where(and(eq(s.bookings.userId, u), eq(s.bookings.kind, "seat"), sql`${s.bookings.status} <> 'cancelled'`));
    expect(held).toHaveLength(1);
  });

  it("[P1-7] the database itself refuses a second seat row for the same user and day", async () => {
    const u = await mkUser(t);
    const sub = await activeSub(t, u);
    const r = await t.call("POST", "/bookings", u, { kind: "seat", date: THU, subscriptionId: sub });
    expect(r.status).toBe(201);
    const first = await dbBooking(t, r.body.id);
    const seats = await t.db.select().from(s.spaces).where(eq(s.spaces.kind, "seat"));
    const other = seats.find((x) => x.id !== first.spaceId)!;
    const err = await t.db.insert(s.bookings).values({
      kind: "seat", spaceId: other.id, userId: u, subscriptionId: sub, startsAt: first.startsAt, endsAt: first.endsAt,
      status: "confirmed", paymentMethod: "included", price: 0,
    }).then(() => null, (e) => e);
    expect(err, "the second seat row was accepted").not.toBeNull();
    // Refused by an exclusion or unique constraint, not by some unrelated column error.
    expect(["23P01", "23505"]).toContain(pgCode(err));
  });

  it("[P1-7] two concurrent included room bookings cannot overspend room minutes", async () => {
    const u = await mkUser(t);
    const sub = await activeSub(t, u, { roomMinutesQuota: 120 });
    const room = await mkRoom(t, { maxMinutes: 120, dailyCapMinutes: 600 });
    const results = await Promise.all([
      t.call("POST", "/bookings", u, roomBody(room, TUE, "10:00", "12:00", "included", sub)),
      t.call("POST", "/bookings", u, roomBody(room, TUE, "13:00", "15:00", "included", sub)),
    ]);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    const used = await t.db.select().from(s.usageEntries).where(eq(s.usageEntries.subscriptionId, sub));
    expect(used.reduce((n, x) => n + x.quantity, 0)).toBeLessThanOrEqual(120);
  });

  it("[P1-7] two concurrent room bookings cannot go over the room's daily cap", async () => {
    const u = await mkUser(t);
    const sub = await activeSub(t, u, { roomMinutesQuota: 600 });
    const room = await mkRoom(t, { maxMinutes: 120, dailyCapMinutes: 120 });
    const results = await Promise.all([
      t.call("POST", "/bookings", u, roomBody(room, WED, "10:00", "12:00", "included", sub)),
      t.call("POST", "/bookings", u, roomBody(room, WED, "13:00", "15:00", "included", sub)),
    ]);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    const held = await t.db.select().from(s.bookings)
      .where(and(eq(s.bookings.userId, u), eq(s.bookings.spaceId, room), sql`${s.bookings.status} <> 'cancelled'`));
    expect(held).toHaveLength(1);
  });
});

// =====================================================================
describe("P1-8 cash and shifts", () => {
  let t: T;
  beforeAll(async () => {
    t = await setup();
  });

  it("[P1-8] cash against a closed shift is refused with no_open_shift, by the API and by the database", async () => {
    const rec = await mkStaff(t);
    const shift = await openShift(t, rec);
    expect((await t.call("POST", `/shifts/${shift}/close`, rec, { countedCash: 0 })).status).toBe(200);
    const u = await mkUser(t);
    const room = await mkRoom(t);
    const id = await book(t, u, roomBody(room, TUE, "10:00", "11:00", "cash"));
    const r = await t.call("POST", "/payments/cash", rec, { bookingId: id, amount: 40, receiptNo: nextReceipt() });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("no_open_shift");
    const err = await t.db.insert(s.payments).values({
      userId: u, purpose: "booking", bookingId: id, amount: 40, method: "cash", status: "paid", receiptNo: nextReceipt(),
      staffId: rec, shiftId: shift, paidAt: NOW,
    }).then(() => null, (e) => e);
    expect(pgCode(err)).toBe("23514"); // the cash trigger's check_violation
    expect(await dbPayments(t, id)).toHaveLength(0);
  });

  it("[P1-8] expectedCash at close includes every payment made in the shift (booking, subscription, extension)", async () => {
    const rec = await mkStaff(t);
    const shift = await openShift(t, rec);
    const u = await mkUser(t);
    const room = await mkRoom(t, { hourlyPrice: 40 });
    const id = await book(t, u, roomBody(room, WED, "10:00", "11:00", "cash"));
    await payCash(t, rec, { bookingId: id }, 40);
    const v = await mkUser(t);
    const sub = await t.call("POST", "/subscriptions", rec, { planId: t.plans.daily.id, startDate: WED, userId: v, acceptContract: true });
    expect(sub.status).toBe(201);
    await payCash(t, rec, { subscriptionId: sub.body.id }, sub.body.pricePaid);
    const ext = await t.call("PATCH", `/bookings/${id}`, rec, { action: "extend", endsAt: at(WED, "12:00"), amount: 40, receiptNo: nextReceipt() });
    expect(ext.status).toBe(200);

    const close = await t.call("POST", `/shifts/${shift}/close`, rec, { countedCash: 0 });
    expect(close.status).toBe(200);
    expect(close.body.expectedCash).toBe(40 + sub.body.pricePaid + 40);
  });

  it("[P1-8] a payment racing the shift close is either counted in expectedCash or refused", async () => {
    const rec = await mkStaff(t);
    const shift = await openShift(t, rec);
    const u = await mkUser(t);
    const room = await mkRoom(t, { hourlyPrice: 40 });
    const id = await book(t, u, roomBody(room, THU, "10:00", "11:00", "cash"));
    const [pay, close] = await Promise.all([
      t.call("POST", "/payments/cash", rec, { bookingId: id, amount: 40, receiptNo: nextReceipt() }),
      t.call("POST", `/shifts/${shift}/close`, rec, { countedCash: 0 }),
    ]);
    expect(close.status).toBe(200);
    if (pay.status === 201) expect(close.body.expectedCash).toBe(40);
    else {
      expect(pay.body.error.code).toBe("no_open_shift");
      expect(close.body.expectedCash).toBe(0);
    }
  });
});

// =====================================================================
describe("P1-9 desks out of service", () => {
  let t: T;
  let deskPlan: string;
  beforeAll(async () => {
    t = await setup();
    deskPlan = await mkPlan(t, { deskAddonPrice: 20 });
  });

  for (const status of ["maintenance", "removed"] as const) {
    it(`[P1-9] selling a subscription with a ${status} desk is refused`, async () => {
      const desk = await mkSpace(t, "desk");
      expect((await t.call("PATCH", `/admin/spaces/${desk}`, "manager", { status })).status).toBe(200);
      const u = await mkUser(t);
      const self = await t.call("POST", "/subscriptions", u, { planId: deskPlan, startDate: TUE, deskSpaceId: desk, acceptContract: true });
      expect(is4xx(self.status)).toBe(true);
      const sold = await t.call("POST", "/subscriptions", "reception", { planId: deskPlan, startDate: TUE, deskSpaceId: desk, userId: u, acceptContract: true });
      expect(is4xx(sold.status)).toBe(true);
      expect(await t.db.select().from(s.subscriptions).where(eq(s.subscriptions.userId, u))).toHaveLength(0);
    });
  }

  it("[P1-9] an active desk can be sold", async () => {
    const desk = await mkSpace(t, "desk");
    const u = await mkUser(t);
    const r = await t.call("POST", "/subscriptions", u, { planId: deskPlan, startDate: TUE, deskSpaceId: desk, acceptContract: true });
    expect(r.status).toBe(201);
  });
});

// =====================================================================
describe("P1-10 verified email and phone", () => {
  let t: T;
  beforeAll(async () => {
    t = await setup();
  });

  for (const [label, extra] of [
    ["emailVerified", { emailVerified: false }],
    ["phoneNumberVerified", { phoneNumberVerified: false }],
  ] as const) {
    it(`[P1-10] a user without ${label} cannot buy a subscription or book`, async () => {
      const u = await mkUser(t, extra);
      const buy = await t.call("POST", "/subscriptions", u, { planId: t.plans.daily.id, startDate: TUE, acceptContract: true });
      expect(is4xx(buy.status)).toBe(true);
      const room = await mkRoom(t);
      const roomR = await t.call("POST", "/bookings", u, roomBody(room, TUE, "10:00", "11:00", "cash"));
      expect(is4xx(roomR.status)).toBe(true);
      const sub = await activeSub(t, u);
      const seat = await t.call("POST", "/bookings", u, { kind: "seat", date: TUE, subscriptionId: sub });
      expect(is4xx(seat.status)).toBe(true);
      expect(await t.db.select().from(s.bookings).where(eq(s.bookings.userId, u))).toHaveLength(0);
    });
  }

  it("[P1-10] a user with both verified can buy and book", async () => {
    const u = await mkUser(t);
    expect((await t.call("POST", "/subscriptions", u, { planId: t.plans.daily.id, startDate: TUE, acceptContract: true })).status).toBe(201);
    const room = await mkRoom(t);
    expect((await t.call("POST", "/bookings", u, roomBody(room, TUE, "10:00", "11:00", "cash"))).status).toBe(201);
  });
});

// =====================================================================
describe("P2 robustness", () => {
  let t: T;
  beforeAll(async () => {
    t = await setup();
  });

  const LEAK = /violates|constraint|relation "|_fk\b|_key\b|spaces_room_rules|subscriptions_desk/i;

  it("[P2] PATCH room rules inconsistent with the saved values is refused with 422 and nothing changes", async () => {
    const room = await mkRoom(t, { slotMinutes: 60, minMinutes: 60, maxMinutes: 180, dailyCapMinutes: 180 });
    for (const patch of [{ minMinutes: 90 }, { maxMinutes: 150 }, { maxMinutes: 30 }, { dailyCapMinutes: 30 }, { slotMinutes: 30, minMinutes: 45 }]) {
      const r = await t.call("PATCH", `/admin/spaces/${room}`, "manager", patch);
      expect(r.status, JSON.stringify(patch)).toBe(422);
    }
    const [row] = await t.db.select().from(s.spaces).where(eq(s.spaces.id, room));
    expect([row.slotMinutes, row.minMinutes, row.maxMinutes, row.dailyCapMinutes]).toEqual([60, 60, 180, 180]);
    // A consistent partial change still works.
    expect((await t.call("PATCH", `/admin/spaces/${room}`, "manager", { maxMinutes: 120 })).status).toBe(200);
  });

  it("[P2] a check-constraint error does not leak table or constraint names", async () => {
    const room = await mkRoom(t, { minMinutes: 120, maxMinutes: 180, dailyCapMinutes: 180 });
    const r = await t.call("PATCH", `/admin/spaces/${room}`, "manager", { maxMinutes: 60 });
    expect(r.status).toBe(422);
    expect(JSON.stringify(r.body)).not.toMatch(LEAK);
  });

  it("[P2] a foreign-key error does not leak table or constraint names", async () => {
    const deskPlan = await mkPlan(t, { deskAddonPrice: 20 });
    const u = await mkUser(t);
    for (const deskSpaceId of [t.space("S1").id, "00000000-0000-4000-8000-000000000000"]) {
      const r = await t.call("POST", "/subscriptions", u, { planId: deskPlan, startDate: TUE, deskSpaceId, acceptContract: true });
      expect(is4xx(r.status)).toBe(true);
      expect(JSON.stringify(r.body)).not.toMatch(LEAK);
    }
  });

  it("[P2] restore re-checks the room's daily cap", async () => {
    const u = await mkUser(t);
    const room = await mkRoom(t, { maxMinutes: 180, dailyCapMinutes: 180 });
    const a = await book(t, u, roomBody(room, WED, "10:00", "12:00", "cash"));
    await release(t, a);
    await book(t, u, roomBody(room, WED, "13:00", "15:00", "cash")); // 120 min; restoring A would make 240 > 180
    const r = await t.call("PATCH", `/bookings/${a}`, u, { action: "restore" });
    expect(r.status).toBe(422);
    expect((await dbBooking(t, a)).status).toBe("released");
  });

  it("[P2] restore with no settings row gives a clean error, not 500", async () => {
    const t2 = await setup();
    const u = await mkUser(t2);
    const room = await mkRoom(t2);
    const id = await book(t2, u, roomBody(room, TUE, "10:00", "11:00", "cash"));
    await release(t2, id);
    await t2.db.delete(s.settings);
    const r = await t2.call("PATCH", `/bookings/${id}`, u, { action: "restore" });
    expect(is4xx(r.status)).toBe(true);
    expect(r.body.error.code).not.toBe("internal");
    expect((await dbBooking(t2, id)).status).toBe("released");
  });
});

// =====================================================================
describe("P2 sign-up", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let auth: any;
  beforeAll(async () => {
    const t = await setup();
    authDb.db = t.db;
    ({ auth } = await import("@/server/auth"));
  });

  const signUp = (body: Record<string, unknown>) =>
    auth.handler(new Request("http://localhost:3000/api/auth/sign-up/email", {
      method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000" }, body: JSON.stringify(body),
    })) as Promise<Response>;

  it("[P2] signing up with a valid otpChannel works (harness control)", async () => {
    const r = await signUp({ name: "Valid", email: `valid${uniq()}@acceptance.test`, password: "long-enough-pw", otpChannel: "sms" });
    expect(r.status).toBe(200);
  });

  it("[P2] signing up with an invalid otpChannel is a 4xx, not 500", async () => {
    const r = await signUp({ name: "Bad", email: `bad${uniq()}@acceptance.test`, password: "long-enough-pw", otpChannel: "fax" });
    expect(is4xx(r.status)).toBe(true);
  });
});
