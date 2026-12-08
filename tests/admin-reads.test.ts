// Current values the admin forms read before saving.
import { describe, expect, it } from "vitest";
import { setup } from "./harness";

describe("admin reads", () => {
  it("spaces in every status, hours, holidays and refund tiers; manager only", async () => {
    const t = await setup();
    const r1 = t.space("R1");
    expect((await t.call("PATCH", `/admin/spaces/${r1.id}`, "manager", { status: "maintenance" })).status).toBe(200);
    expect((await t.call("GET", "/spaces")).body.map((x: { id: string }) => x.id)).not.toContain(r1.id);
    const all = await t.call("GET", "/admin/spaces", "manager");
    expect(all.status).toBe(200);
    expect(all.body).toEqual(expect.arrayContaining([expect.objectContaining({ id: r1.id, status: "maintenance" })]));

    const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) =>
      weekday === 5 ? { weekday, closed: true, opensAt: null, closesAt: null } : { weekday, closed: false, opensAt: "08:30", closesAt: "22:00" });
    expect((await t.call("PUT", "/admin/opening-hours", "manager", week)).status).toBe(200);
    expect((await t.call("GET", "/admin/opening-hours", "manager")).body).toEqual(week);

    expect((await t.call("POST", "/admin/holidays", "manager", { day: "2027-01-01", reason: "past" })).status).toBe(201);
    expect((await t.call("POST", "/admin/holidays", "manager", { day: "2027-01-20", reason: "Eid" })).status).toBe(201);
    expect((await t.call("GET", "/admin/holidays", "manager")).body).toEqual([{ day: "2027-01-20", reason: "Eid" }]);
    expect((await t.call("GET", "/admin/holidays?from=2026-12-01", "manager")).body).toHaveLength(2);

    const tiers = await t.call("GET", "/admin/refund-tiers", "manager");
    expect(tiers.body.map((x: { bookingKind: string }) => x.bookingKind)).toEqual(["seat", "room"]);
    expect(tiers.body[1].tiers).toEqual([
      { minHoursBefore: 0, refundPercent: 0 }, { minHoursBefore: 24, refundPercent: 50 }, { minHoursBefore: 48, refundPercent: 100 },
    ]);

    for (const p of ["/admin/spaces", "/admin/opening-hours", "/admin/holidays", "/admin/refund-tiers"]) {
      expect((await t.call("GET", p, "reception")).status).toBe(403);
    }
  });
});

describe("admin summary", () => {
  it("money taken today (cash + DPay), bookings, inside, pending work; manager only", async () => {
    const t = await setup();
    expect((await t.call("POST", "/shifts", "reception")).status).toBe(201);
    const sub = await t.call("POST", "/subscriptions", "reception", { planId: t.plans.daily.id, startDate: "2027-01-04", userId: "bob", acceptContract: true });
    expect((await t.call("POST", "/payments/cash", "reception", { subscriptionId: sub.body.id, amount: sub.body.pricePaid, receiptNo: 9100 })).status).toBe(201);
    const r = await t.call("GET", "/admin/summary", "manager");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ date: "2027-01-04", cashToday: sub.body.pricePaid, onlineToday: 0, revenueToday: sub.body.pricePaid, insideNow: 0, pendingReview: 0, pendingStrikes: 0 });
    expect(r.body.capacity).toBeGreaterThan(0);
    expect((await t.call("GET", "/admin/summary?date=2027-01-05", "manager")).body.revenueToday).toBe(0);
    expect((await t.call("GET", "/admin/summary", "reception")).status).toBe(403);
  });
});
