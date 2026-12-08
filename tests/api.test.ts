import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import * as s from "@db/schema";
import { setup } from "./harness";

let t: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => {
  t = await setup();
});

const TUE = "2027-01-05";
const at = (time: string) => `${TUE}T${time}:00+02:00`;

describe("auth and validation", () => {
  it("lists plans without signing in", async () => {
    const r = await t.call("GET", "/plans");
    expect(r.status).toBe(200);
    expect(r.body.map((p: { name: string }) => p.name)).toContain("Advanced");
  });

  it("refuses admin routes by role", async () => {
    expect((await t.call("POST", "/admin/plans", undefined, {})).status).toBe(401);
    expect((await t.call("POST", "/admin/plans", "alice", {})).status).toBe(403);
    expect((await t.call("POST", "/admin/plans", "reception", {})).status).toBe(403);
  });

  it("answers bad input with 422 and the failing fields", async () => {
    const r = await t.call("POST", "/admin/plans", "manager", { name: "", kind: "weekly", price: -1 });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("validation_error");
    const paths = r.body.error.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(expect.arrayContaining(["name", "kind", "price", "durationDays"]));
  });

  it("refuses a daily plan longer than 1 day", async () => {
    const r = await t.call("POST", "/admin/plans", "manager", { name: "x", kind: "daily", price: 10, durationDays: 2 });
    expect(r.status).toBe(422);
  });

  it("refuses a room with inconsistent rules", async () => {
    const r = await t.call("POST", "/admin/spaces", "manager", {
      kind: "room", name: "R9", capacity: 5, slotMinutes: 60, minMinutes: 90, maxMinutes: 60, dailyCapMinutes: 60, hourlyPrice: 10,
    });
    expect(r.status).toBe(422);
  });

  it("serves the OpenAPI document", async () => {
    const r = await t.call("GET", "/openapi.json");
    expect(r.status).toBe(200);
    expect(Object.keys(r.body.paths)).toEqual(expect.arrayContaining(["/api/v1/bookings", "/api/v1/reception/now"]));
  });
});

let aliceSub: string;

describe("subscriptions and cash", () => {
  it("sells a monthly plan with a locker, pending until paid", async () => {
    const r = await t.call("POST", "/subscriptions", "alice", { planId: t.plans.advanced.id, startDate: "2027-01-04", acceptContract: true });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe("pending_payment");
    expect(r.body.pricePaid).toBe(750);
    expect(r.body.lockerId).not.toBeNull();
    aliceSub = r.body.id;
  });

  it("keeps the sold price when the manager changes the plan", async () => {
    const r = await t.call("PATCH", `/admin/plans/${t.plans.advanced.id}`, "manager", { price: 800 });
    expect(r.status).toBe(200);
    const [sub] = await t.db.select().from(s.subscriptions).where(eq(s.subscriptions.id, aliceSub));
    expect(sub.pricePaid).toBe(750);
  });

  it("refuses a minor without guardian consent", async () => {
    const r = await t.call("POST", "/subscriptions", "minor", { planId: t.plans.daily.id, startDate: TUE, acceptContract: true });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("guardian_consent");
  });

  it("needs an open shift and the exact amount for cash", async () => {
    const pay = { subscriptionId: aliceSub, amount: 750, receiptNo: 1 };
    expect((await t.call("POST", "/payments/cash", "reception", pay)).body.error.code).toBe("no_open_shift");
    expect((await t.call("POST", "/shifts", "reception")).status).toBe(201);
    expect((await t.call("POST", "/shifts", "reception")).status).toBe(409); // one open shift per person
    const wrong = await t.call("POST", "/payments/cash", "reception", { ...pay, amount: 700 });
    expect(wrong.status).toBe(422);
    expect(wrong.body.error.details.due).toBe(750);
    expect((await t.call("POST", "/payments/cash", "reception", pay)).status).toBe(201);
    const [sub] = await t.db.select().from(s.subscriptions).where(eq(s.subscriptions.id, aliceSub));
    expect(sub.status).toBe("active");
  });

  it("refuses a subscriber recording cash", async () => {
    expect((await t.call("POST", "/payments/cash", "alice", { subscriptionId: aliceSub, amount: 1, receiptNo: 9 })).status).toBe(403);
  });
});

describe("seat bookings", () => {
  const daily: Record<string, string> = {};

  it("auto-assigns a free seat for the day", async () => {
    const r = await t.call("POST", "/bookings", "alice", { kind: "seat", date: TUE, subscriptionId: aliceSub });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe("confirmed");
    expect(r.body.spaceName).toBe("S1");
    expect(r.body.amountDue).toBe(0);
  });

  it("gives one seat per person per day", async () => {
    const r = await t.call("POST", "/bookings", "alice", { kind: "seat", date: TUE, subscriptionId: aliceSub });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("already_booked");
  });

  it("lets reception sell a walk-in daily pass and book the next seat", async () => {
    for (const who of ["bob", "carol"]) {
      const sub = await t.call("POST", "/subscriptions", "reception", { planId: t.plans.daily.id, startDate: TUE, userId: who, acceptContract: true });
      expect(sub.status).toBe(201);
      daily[who] = sub.body.id;
    }
    const bob = await t.call("POST", "/bookings", "reception", { kind: "seat", date: TUE, subscriptionId: daily.bob, userId: "bob" });
    expect(bob.status).toBe(201);
    expect(bob.body.spaceName).toBe("S2");
    expect(bob.body.source).toBe("walk_in");
    expect(bob.body.status).toBe("pending_payment"); // the daily pass is not paid yet
  });

  it("says full when every seat is taken", async () => {
    const r = await t.call("POST", "/bookings", "carol", { kind: "seat", date: TUE, subscriptionId: daily.carol });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("full");
  });

  it("confirms the seat once the daily pass is paid in cash", async () => {
    expect((await t.call("POST", "/payments/cash", "reception", { subscriptionId: daily.bob, amount: 50, receiptNo: 2 })).status).toBe(201);
    const [b] = await t.db.select().from(s.bookings).where(eq(s.bookings.userId, "bob"));
    expect(b.status).toBe("confirmed");
  });

  it("refuses a closed day", async () => {
    const sub = await t.call("POST", "/subscriptions", "carol", { planId: t.plans.daily.id, startDate: "2027-01-08", acceptContract: true });
    expect(sub.status).toBe(422); // Friday is closed
    expect(sub.body.error.code).toBe("closed");
  });

  it("shows free seats", async () => {
    const r = await t.call("GET", `/availability?date=${TUE}&kind=seat`);
    expect(r.body.seats).toEqual({ total: 2, free: 0 });
  });
});

describe("room bookings", () => {
  const R1 = () => t.space("R1").id;
  let aliceRoom: string;
  let bobRoom: string;

  it("books a room from the plan balance and deducts the minutes", async () => {
    const r = await t.call("POST", "/bookings", "alice", {
      kind: "room", spaceId: R1(), startsAt: at("10:00"), endsAt: at("12:00"), attendees: 4, paymentMethod: "included", subscriptionId: aliceSub,
    });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe("confirmed");
    aliceRoom = r.body.id;
    const used = await t.db.select().from(s.usageEntries).where(eq(s.usageEntries.bookingId, aliceRoom));
    expect(used[0].quantity).toBe(120);
  });

  it("refuses an overlapping room booking", async () => {
    const r = await t.call("POST", "/bookings", "bob", {
      kind: "room", spaceId: R1(), startsAt: at("11:00"), endsAt: at("12:00"), attendees: 2, paymentMethod: "cash",
    });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("conflict");
  });

  it("refuses off-slot times, too many people and the past", async () => {
    const base = { kind: "room", spaceId: R1(), attendees: 2, paymentMethod: "cash" };
    expect((await t.call("POST", "/bookings", "bob", { ...base, startsAt: at("12:30"), endsAt: at("13:30") })).body.error.code).toBe("slot");
    expect((await t.call("POST", "/bookings", "bob", { ...base, attendees: 11, startsAt: at("12:00"), endsAt: at("13:00") })).body.error.code).toBe("capacity");
    expect((await t.call("POST", "/bookings", "bob", { ...base, startsAt: "2027-01-03T12:00:00+02:00", endsAt: "2027-01-03T13:00:00+02:00" })).body.error.code).toBe("past");
  });

  it("holds a cash room booking until paid, and only takes cash for cash bookings", async () => {
    const cash = await t.call("POST", "/bookings", "bob", {
      kind: "room", spaceId: R1(), startsAt: at("12:00"), endsAt: at("13:00"), attendees: 2, paymentMethod: "cash",
    });
    expect(cash.status).toBe(201);
    expect(cash.body.status).toBe("pending_payment");
    expect(cash.body.amountDue).toBe(50);
    bobRoom = cash.body.id;

    const online = await t.call("POST", "/bookings", "carol", {
      kind: "room", spaceId: R1(), startsAt: at("15:00"), endsAt: at("16:00"), attendees: 2, paymentMethod: "online",
    });
    expect(online.status).toBe(201);
    const refused = await t.call("POST", "/payments/cash", "reception", { bookingId: online.body.id, amount: 50, receiptNo: 3 });
    expect(refused.status).toBe(422);
    expect(refused.body.error.code).toBe("not_cash_booking");

    const paid = await t.call("POST", "/payments/cash", "reception", { bookingId: bobRoom, amount: 50, receiptNo: 4 });
    expect(paid.status).toBe(201);
    expect(paid.body).not.toHaveProperty("staffId");
    expect(paid.body).not.toHaveProperty("shiftId");
  });

  it("refuses a duplicate receipt number", async () => {
    const r = await t.call("POST", "/bookings", "bob", {
      kind: "room", spaceId: R1(), startsAt: at("17:00"), endsAt: at("18:00"), attendees: 2, paymentMethod: "cash",
    });
    const dup = await t.call("POST", "/payments/cash", "reception", { bookingId: r.body.id, amount: 50, receiptNo: 4 });
    expect(dup.status).toBe(409);
  });

  it("lets only reception extend, and only into free time", async () => {
    expect((await t.call("PATCH", `/bookings/${aliceRoom}`, "alice", { action: "extend", endsAt: at("13:00") })).status).toBe(403);
    const taken = await t.call("PATCH", `/bookings/${aliceRoom}`, "reception", { action: "extend", endsAt: at("13:00") });
    expect(taken.status).toBe(409); // Bob holds 12:00–13:00
  });

  it("cancels with the refund tier the manager set", async () => {
    // 28 hours before the start: the 24-hour tier gives 50% of the 50 LYD paid.
    const r = await t.call("PATCH", `/bookings/${bobRoom}`, "bob", { action: "cancel" });
    expect(r.status).toBe(200);
    expect(r.body.booking.status).toBe("cancelled");
    expect(r.body.refundDue).toBe(25);
  });

  it("extends once the time is free, and takes the extra minutes from the balance", async () => {
    const r = await t.call("PATCH", `/bookings/${aliceRoom}`, "reception", { action: "extend", endsAt: at("13:00") });
    expect(r.status).toBe(200);
    expect(r.body.booking.endsAt).toBe(new Date(at("13:00")).toISOString());
    const used = await t.db.select().from(s.usageEntries).where(eq(s.usageEntries.bookingId, aliceRoom));
    expect(used.reduce((n, u) => n + u.quantity, 0)).toBe(180);
  });

  it("enforces the room's daily cap per person", async () => {
    const r = await t.call("PATCH", `/bookings/${aliceRoom}`, "reception", { action: "extend", endsAt: at("14:00") });
    expect(r.status).toBe(422); // 240 minutes > max 180
  });

  it("never deletes a booking", async () => {
    await expect(t.db.delete(s.bookings).where(eq(s.bookings.id, aliceRoom))).rejects.toThrow();
  });

  it("writes the audit trail with the acting user", async () => {
    const rows = await t.db.select().from(s.auditLog).where(eq(s.auditLog.entityId, aliceRoom));
    expect(rows.some((r) => r.action === "update" && r.actorId === "reception")).toBe(true);
  });
});

describe("reception", () => {
  it("lists today's people with only the last 4 ID digits", async () => {
    const r = await t.call("GET", "/reception/today", "reception");
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain("nationalIdEnc");
  });

  it("shows who is inside and checks out someone who forgot", async () => {
    const [v] = await t.db.insert(s.visits).values({ userId: "alice", checkinAt: new Date() }).returning();
    const now = await t.call("GET", "/reception/now", "reception");
    expect(now.body.inside).toBe(1);
    expect(now.body.capacity).toBe(3);
    expect(now.body.people[0].name).toBe("Alice");
    expect((await t.call("POST", `/reception/visits/${v.id}/checkout`, "reception")).status).toBe(200);
    expect((await t.call("POST", `/reception/visits/${v.id}/checkout`, "reception")).status).toBe(404);
    expect((await t.call("GET", "/reception/now", "reception")).body.inside).toBe(0);
  });

  it("closes the shift and shows the cash difference", async () => {
    const [shift] = await t.db.select().from(s.shifts).where(eq(s.shifts.staffId, "reception"));
    const r = await t.call("POST", `/shifts/${shift.id}/close`, "reception", { countedCash: 845 });
    expect(r.status).toBe(200);
    expect(r.body.expectedCash).toBe(850); // 750 + 50 + 50
    expect(r.body.difference).toBe(-5);
  });

  it("accepts a full week of opening hours in HH:MM", async () => {
    const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) =>
      weekday === 5 ? { weekday, closed: true, opensAt: null, closesAt: null } : { weekday, closed: false, opensAt: "09:00", closesAt: "21:00" });
    expect((await t.call("PUT", "/admin/opening-hours", "manager", week)).status).toBe(200);
    const bad = week.map((d) => (d.closed ? d : { ...d, opensAt: "9am" }));
    expect((await t.call("PUT", "/admin/opening-hours", "manager", bad)).status).toBe(422);
  });

  it("never sends internal columns", async () => {
    const plans = await t.call("GET", "/plans");
    expect(plans.body[0]).not.toHaveProperty("createdAt");
    const bookings = await t.call("GET", "/me/bookings", "alice");
    expect(bookings.body[0]).not.toHaveProperty("changedBy");
    expect(bookings.body[0]).not.toHaveProperty("releasedAt");
    const subs = await t.call("GET", "/me/subscriptions", "alice");
    expect(subs.body[0]).not.toHaveProperty("contractVersionId");
  });

  it("refuses opening hours that are not 7 days", async () => {
    const r = await t.call("PUT", "/admin/opening-hours", "manager", [{ weekday: 0, closed: true, opensAt: null, closesAt: null }]);
    expect(r.status).toBe(422);
  });
});
