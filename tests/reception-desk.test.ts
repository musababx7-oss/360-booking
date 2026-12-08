// Reception desk reads used by the reception pages: my open shift, a member's summary, amountDue on today's list.
import { describe, expect, it } from "vitest";
import { setup } from "./harness";

describe("reception desk reads", () => {
  it("GET /shifts/current: null before opening, then the open shift with the cash taken", async () => {
    const t = await setup();
    expect((await t.call("GET", "/shifts/current", "reception")).body).toEqual({ shift: null, cashTotal: 0 });
    const opened = await t.call("POST", "/shifts", "reception");
    const sub = await t.call("POST", "/subscriptions", "reception", { planId: t.plans.daily.id, startDate: "2027-01-04", userId: "bob", acceptContract: true });
    expect(sub.status).toBe(201);
    const pay = await t.call("POST", "/payments/cash", "reception", { subscriptionId: sub.body.id, amount: sub.body.pricePaid, receiptNo: 9001 });
    expect(pay.status).toBe(201);
    const cur = await t.call("GET", "/shifts/current", "reception");
    expect(cur.status).toBe(200);
    expect(cur.body.shift.id).toBe(opened.body.id);
    expect(cur.body.cashTotal).toBe(sub.body.pricePaid);
    expect((await t.call("GET", "/shifts/current", "alice")).status).toBe(403);
  });

  it("GET /reception/users/{id}: plans and bookings with the exact amount due, credit, inside", async () => {
    const t = await setup();
    const sub = await t.call("POST", "/subscriptions", "reception", { planId: t.plans.daily.id, startDate: "2027-01-04", userId: "carol", acceptContract: true });
    const r = await t.call("GET", "/reception/users/carol", "reception");
    expect(r.status).toBe(200);
    expect(r.body.user).toMatchObject({ id: "carol", hasActiveDevice: false });
    expect(r.body.subscriptions).toEqual([expect.objectContaining({ id: sub.body.id, status: "pending_payment", amountDue: sub.body.pricePaid })]);
    expect(r.body.credit).toBe(0);
    expect(r.body.insideVisitId).toBeNull();
    expect((await t.call("GET", "/reception/users/nobody", "reception")).status).toBe(404);
    expect((await t.call("GET", "/reception/users/carol", "carol")).status).toBe(403);
  });

  it("GET /reception/today items carry amountDue", async () => {
    const t = await setup();
    const room = t.space("R1");
    const b = await t.call("POST", "/bookings", "alice", {
      kind: "room", spaceId: room.id, startsAt: "2027-01-04T12:00:00+02:00", endsAt: "2027-01-04T13:00:00+02:00", attendees: 2, paymentMethod: "cash",
    });
    expect(b.status).toBe(201);
    const today = await t.call("GET", "/reception/today", "reception");
    const item = today.body.find((x: { bookingId: string }) => x.bookingId === b.body.id);
    expect(item.amountDue).toBe(b.body.amountDue);
  });
});
