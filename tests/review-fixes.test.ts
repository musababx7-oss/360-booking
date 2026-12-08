// One regression test per code-review fix. Each block starts from its own fresh database.
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import * as s from "@db/schema";
import { NOW, setup } from "./harness";

const TUE = "2027-01-05";
const at = (time: string, day = TUE) => `${day}T${time}:00+02:00`;
type T = Awaited<ReturnType<typeof setup>>;

/** An active Advanced subscription for a user, paid in cash. */
async function paidMonthly(t: T, user: string, receiptNo: number) {
  const sub = await t.call("POST", "/subscriptions", "reception", { planId: t.plans.advanced.id, startDate: "2027-01-04", userId: user, acceptContract: true });
  expect(sub.status).toBe(201);
  expect((await t.call("POST", "/payments/cash", "reception", { subscriptionId: sub.body.id, amount: sub.body.pricePaid, receiptNo })).status).toBe(201);
  return sub.body.id as string;
}

describe("P0 #1 + A: cash extend is paid, price is stored", () => {
  let t: T;
  let room: string;
  beforeAll(async () => {
    t = await setup();
    await t.call("POST", "/shifts", "reception");
    const b = await t.call("POST", "/bookings", "bob", {
      kind: "room", spaceId: t.space("R1").id, startsAt: at("10:00"), endsAt: at("11:00"), attendees: 2, paymentMethod: "cash",
    });
    room = b.body.id;
    expect((await t.call("POST", "/payments/cash", "reception", { bookingId: room, amount: 50, receiptNo: 1 })).status).toBe(201);
  });

  it("keeps the booked price when the manager changes the room price", async () => {
    expect((await t.call("PATCH", `/admin/spaces/${t.space("R1").id}`, "manager", { hourlyPrice: 80 })).status).toBe(200);
    const mine = await t.call("GET", "/me/bookings", "bob");
    expect(mine.body[0].amountDue).toBe(50);
    expect(mine.body[0].amountPaid).toBe(50);
  });

  it("asks for the exact extra cash and a receipt, then extends and stays confirmed", async () => {
    const none = await t.call("PATCH", `/bookings/${room}`, "reception", { action: "extend", endsAt: at("12:00") });
    expect(none.status).toBe(422);
    expect(none.body.error.code).toBe("payment_required");
    expect(none.body.error.details.due).toBe(80); // the added hour at today's price
    const wrong = await t.call("PATCH", `/bookings/${room}`, "reception", { action: "extend", endsAt: at("12:00"), amount: 50, receiptNo: 2 });
    expect(wrong.body.error.code).toBe("amount_mismatch");
    const ok = await t.call("PATCH", `/bookings/${room}`, "reception", { action: "extend", endsAt: at("12:00"), amount: 80, receiptNo: 2 });
    expect(ok.status).toBe(200);
    expect(ok.body.booking.status).toBe("confirmed");
    expect(ok.body.booking.amountDue).toBe(130);
    expect(ok.body.booking.amountPaid).toBe(130);
  });

  it("refuses to extend an unpaid online booking (F19: the original must be paid first)", async () => {
    const b = await t.call("POST", "/bookings", "carol", {
      kind: "room", spaceId: t.space("R1").id, startsAt: at("15:00"), endsAt: at("16:00"), attendees: 2, paymentMethod: "online",
    });
    const r = await t.call("PATCH", `/bookings/${b.body.id}`, "reception", { action: "extend", endsAt: at("17:00") });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("unpaid_booking");
  });
});

describe("P0 #2: cancelling after the start", () => {
  let t: T;
  let sub: string;
  beforeAll(async () => {
    t = await setup();
    await t.call("POST", "/shifts", "reception");
    sub = await paidMonthly(t, "alice", 1);
  });

  async function startedRoom() {
    // Already running: 07:00–09:00 Monday, inserted directly because the API refuses past starts.
    const [b] = await t.db.insert(s.bookings).values({
      kind: "room", spaceId: t.space("R1").id, userId: "alice", subscriptionId: sub, attendees: 2, price: 0,
      startsAt: new Date(NOW.getTime() - 3_600_000), endsAt: new Date(NOW.getTime() + 3_600_000),
      status: "confirmed", paymentMethod: "included",
    }).returning();
    await t.db.insert(s.usageEntries).values({ userId: "alice", subscriptionId: sub, kind: "room_minutes", quantity: 120, bookingId: b.id });
    return b.id;
  }

  it("refuses the owner once the booking has started", async () => {
    const id = await startedRoom();
    const r = await t.call("PATCH", `/bookings/${id}`, "alice", { action: "cancel" });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("already_started");
  });

  it("lets reception cancel with a reason, and keeps the used minutes used", async () => {
    const id = (await t.db.select().from(s.bookings).where(eq(s.bookings.userId, "alice")))[0].id;
    const noReason = await t.call("PATCH", `/bookings/${id}`, "reception", { action: "cancel" });
    expect(noReason.body.error.code).toBe("reason_required");
    expect((await t.call("PATCH", `/bookings/${id}`, "reception", { action: "cancel", reason: "projector broke" })).status).toBe(200);
    const [u] = await t.db.select().from(s.usageEntries).where(eq(s.usageEntries.bookingId, id));
    expect(u.reversedAt).toBeNull();
  });

  it("gives minutes back before the start by marking the entry, never deleting it", async () => {
    const b = await t.call("POST", "/bookings", "alice", {
      kind: "room", spaceId: t.space("R1").id, startsAt: at("10:00"), endsAt: at("12:00"), attendees: 2, paymentMethod: "included", subscriptionId: sub,
    });
    expect((await t.call("PATCH", `/bookings/${b.body.id}`, "alice", { action: "cancel" })).status).toBe(200);
    const rows = await t.db.select().from(s.usageEntries).where(eq(s.usageEntries.bookingId, b.body.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].reversedAt).not.toBeNull();
    await expect(t.db.delete(s.usageEntries).where(eq(s.usageEntries.bookingId, b.body.id))).rejects.toThrow();
    // 300 − 120 used by the started booking: the reversed 120 are free again, so 180 can be booked.
    const again = await t.call("POST", "/bookings", "alice", {
      kind: "room", spaceId: t.space("R1").id, startsAt: at("10:00", "2027-01-06"), endsAt: at("13:00", "2027-01-06"),
      attendees: 2, paymentMethod: "included", subscriptionId: sub,
    });
    expect(again.status).toBe(201);
  });
});

describe("P0 #3: unpaid subscriptions expire and stop holding places", () => {
  let t: T;
  beforeAll(async () => {
    t = await setup();
  });

  it("allows one unpaid subscription per person", async () => {
    const first = await t.call("POST", "/subscriptions", "alice", { planId: t.plans.advanced.id, startDate: "2027-01-04", acceptContract: true });
    expect(first.status).toBe(201);
    const [row] = await t.db.select().from(s.subscriptions).where(eq(s.subscriptions.id, first.body.id));
    expect(row.payBy!.getTime()).toBe(NOW.getTime() + 15 * 60000); // the manager's pay-hold time
    const second = await t.call("POST", "/subscriptions", "alice", { planId: t.plans.daily.id, startDate: TUE, acceptContract: true });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("pending_exists");
  });

  it("cancels an expired one, frees its locker, and refuses cash for it", async () => {
    const [sub] = await t.db.select().from(s.subscriptions).where(eq(s.subscriptions.userId, "alice"));
    await t.db.update(s.subscriptions).set({ payBy: new Date(NOW.getTime() - 60000) }).where(eq(s.subscriptions.id, sub.id));
    await t.call("POST", "/shifts", "reception");
    const late = await t.call("POST", "/payments/cash", "reception", { subscriptionId: sub.id, amount: 750, receiptNo: 1 });
    expect(late.body.error.code).toBe("expired");

    // Bob gets the only locker, which Alice's unpaid subscription was holding.
    const bob = await t.call("POST", "/subscriptions", "bob", { planId: t.plans.advanced.id, startDate: "2027-01-04", acceptContract: true });
    expect(bob.status).toBe(201);
    expect(bob.body.lockerId).toBe(sub.lockerId);
    const [after] = await t.db.select().from(s.subscriptions).where(eq(s.subscriptions.id, sub.id));
    expect(after.status).toBe("cancelled");
  });
});

describe("unpaid room bookings expire too", () => {
  it("frees the room once pay-by has passed, as cancelled (not released)", async () => {
    const t = await setup();
    const room = { kind: "room", spaceId: t.space("R1").id, startsAt: at("10:00"), endsAt: at("11:00"), attendees: 2, paymentMethod: "online" };
    const first = await t.call("POST", "/bookings", "carol", room);
    expect((await t.call("POST", "/bookings", "bob", room)).status).toBe(409);
    await t.db.update(s.bookings).set({ payBy: new Date(NOW.getTime() - 60000) }).where(eq(s.bookings.id, first.body.id));
    expect((await t.call("POST", "/bookings", "bob", room)).status).toBe(201);
    const [old] = await t.db.select().from(s.bookings).where(eq(s.bookings.id, first.body.id));
    expect(old.status).toBe("cancelled");
  });
});

describe("P0 #4 + P1 #7: who may book", () => {
  let t: T;
  beforeAll(async () => {
    t = await setup();
  });

  it("lets a user whose suspension has ended book again", async () => {
    await t.db.update(s.user).set({ status: "suspended", suspendedUntil: new Date(NOW.getTime() - 60000) }).where(eq(s.user.id, "carol"));
    expect((await t.call("POST", "/subscriptions", "carol", { planId: t.plans.daily.id, startDate: TUE, acceptContract: true })).status).toBe(201);
  });

  it("still refuses during a suspension", async () => {
    await t.db.update(s.user).set({ status: "suspended", suspendedUntil: new Date(NOW.getTime() + 60000) }).where(eq(s.user.id, "bob"));
    expect((await t.call("POST", "/subscriptions", "reception", { planId: t.plans.daily.id, startDate: TUE, userId: "bob", acceptContract: true })).body.error.code).toBe("suspended");
  });

  it("refuses someone who has not confirmed email and phone", async () => {
    const r = await t.call("POST", "/subscriptions", "dave", { planId: t.plans.daily.id, startDate: TUE, acceptContract: true });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("not_verified");
    await t.db.update(s.user).set({ emailVerified: true }).where(eq(s.user.id, "dave"));
    expect((await t.call("POST", "/subscriptions", "dave", { planId: t.plans.daily.id, startDate: TUE, acceptContract: true })).body.error.code).toBe("not_verified");
  });
});

describe("P0 C: extending from a subscription that is no longer active", () => {
  it("refuses", async () => {
    const t = await setup();
    await t.call("POST", "/shifts", "reception");
    const sub = await paidMonthly(t, "alice", 1);
    const b = await t.call("POST", "/bookings", "alice", {
      kind: "room", spaceId: t.space("R1").id, startsAt: at("10:00"), endsAt: at("11:00"), attendees: 2, paymentMethod: "included", subscriptionId: sub,
    });
    await t.db.update(s.subscriptions).set({ status: "frozen" }).where(eq(s.subscriptions.id, sub));
    const r = await t.call("PATCH", `/bookings/${b.body.id}`, "reception", { action: "extend", endsAt: at("12:00") });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("subscription_inactive");
  });
});

describe("P1: database and desk rules", () => {
  let t: T;
  beforeAll(async () => {
    t = await setup();
  });

  it("#5 keeps one seat per person even if two inserts race", async () => {
    await t.call("POST", "/shifts", "reception");
    const sub = await paidMonthly(t, "alice", 1);
    const seat = { kind: "seat" as const, userId: "alice", subscriptionId: sub, paymentMethod: "included" as const, price: 0, status: "confirmed" as const,
      startsAt: new Date(at("09:00")), endsAt: new Date(at("21:00")) };
    await t.db.insert(s.bookings).values({ ...seat, spaceId: t.space("S1").id });
    await expect(t.db.insert(s.bookings).values({ ...seat, spaceId: t.space("S2").id })).rejects.toThrow();
  });

  it("D refuses a desk that is under maintenance", async () => {
    const [plan] = await t.db.insert(s.plans).values({ name: "Desk", kind: "monthly", price: 900, durationDays: 30, includesDesk: true }).returning();
    await t.db.update(s.spaces).set({ status: "maintenance" }).where(eq(s.spaces.id, t.space("D1").id));
    const r = await t.call("POST", "/subscriptions", "bob", { planId: plan.id, startDate: TUE, deskSpaceId: t.space("D1").id, acceptContract: true });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("desk_unavailable");
  });
});

describe("P2", () => {
  it("B checks a room PATCH against the rules it did not change", async () => {
    const t = await setup();
    // R1 has a 60-minute slot: a 90-minute minimum no longer fits.
    const r = await t.call("PATCH", `/admin/spaces/${t.space("R1").id}`, "manager", { minMinutes: 90 });
    expect(r.status).toBe(422);
    expect(r.body.error.details[0].path).toBe("minMinutes");
  });

});

describe("migration 0002 on a database that already has rows", () => {
  it("backfills price and pay_by, keeps one unpaid subscription per person", async () => {
    const { PGlite } = await import("@electric-sql/pglite");
    const { btree_gist } = await import("@electric-sql/pglite/contrib/btree_gist");
    const fs = await import("node:fs");
    const path = await import("node:path");
    const db = new PGlite({ extensions: { btree_gist } });
    const apply = async (file: string) => {
      const sql = fs.readFileSync(path.resolve(__dirname, "../db/migrations", file), "utf8");
      for (const stmt of sql.split("--> statement-breakpoint")) if (stmt.trim()) await db.exec(stmt);
    };
    await apply("0000_schema.sql");
    await apply("0001_rules.sql");
    await db.exec(`
      INSERT INTO "user" (id, name, email) VALUES ('u', 'U', 'u@test');
      INSERT INTO spaces (id, kind, name, capacity, slot_minutes, min_minutes, max_minutes, daily_cap_minutes, hourly_price)
        VALUES ('00000000-0000-0000-0000-000000000001', 'room', 'R', 4, 60, 60, 180, 180, 40);
      INSERT INTO plans (id, name, kind, price, duration_days) VALUES ('00000000-0000-0000-0000-000000000002', 'P', 'monthly', 100, 30);
      INSERT INTO subscriptions (user_id, plan_id, starts_at, ends_at, price_paid, print_pages_quota, room_minutes_quota, created_at)
        VALUES ('u', '00000000-0000-0000-0000-000000000002', '2027-01-01', '2027-01-31', 100, 0, 0, '2026-12-01'),
               ('u', '00000000-0000-0000-0000-000000000002', '2027-02-01', '2027-03-03', 100, 0, 0, '2026-12-02');
      INSERT INTO bookings (kind, space_id, user_id, starts_at, ends_at, attendees, payment_method)
        VALUES ('room', '00000000-0000-0000-0000-000000000001', 'u', '2027-01-05T10:00:00+02', '2027-01-05T11:30:00+02', 2, 'cash');
    `);
    await apply("0002_review_fixes.sql");
    const price = await db.query<{ price: string }>(`SELECT price FROM bookings`);
    expect(Number(price.rows[0].price)).toBe(60); // 1.5 h × 40
    const subs = await db.query<{ status: string; pay_by: Date | null }>(`SELECT status, pay_by FROM subscriptions ORDER BY created_at`);
    expect(subs.rows.map((r) => r.status)).toEqual(["cancelled", "pending_payment"]);
    expect(subs.rows[1].pay_by).not.toBeNull();
  });
});
