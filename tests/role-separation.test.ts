// The manager cannot use the reception desk or book; reception keeps the desk. (User rule, Dec 2026.)
import { describe, expect, it } from "vitest";
import { setup } from "./harness";

describe("role separation", () => {
  it("the manager is refused at the desk and cannot book, subscribe or accept invites", async () => {
    const t = await setup();
    const room = t.space("R1");
    const refused = [
      ["POST", "/bookings", { kind: "room", spaceId: room.id, startsAt: "2027-01-05T10:00:00+02:00", endsAt: "2027-01-05T11:00:00+02:00", attendees: 2, paymentMethod: "cash" }],
      ["POST", "/subscriptions", { planId: t.plans.daily.id, startDate: "2027-01-05", acceptContract: true }],
      ["POST", "/subscriptions", { planId: t.plans.daily.id, startDate: "2027-01-05", userId: "bob", acceptContract: true }],
      ["GET", "/reception/today"], ["GET", "/reception/now"], ["GET", "/reception/users?q=bob"], ["GET", "/reception/users/bob"],
      ["POST", "/payments/cash", { subscriptionId: crypto.randomUUID(), amount: 1, receiptNo: 1 }],
      ["POST", "/reception/activations", { userId: "bob" }],
      ["POST", "/reception/checkins", { clientEventId: crypto.randomUUID(), userId: "bob", direction: "in", reason: "x" }],
      ["POST", "/checkins/qr", { token: "x", clientEventId: crypto.randomUUID() }],
      ["POST", "/reception/usage/print", { userId: "bob", pages: 1 }],
      ["POST", `/reception/access-events/${crypto.randomUUID()}/report-sharing`, { note: "x" }],
      ["POST", `/invites/${"a".repeat(43)}/accept`],
    ] as const;
    for (const [method, url, body] of refused) {
      const r = await t.call(method, url, "manager", body);
      expect(r.status, `${method} ${url}`).toBe(403);
    }
    // the manager still runs their own shift for cash payouts, and reads the admin pages
    expect((await t.call("POST", "/shifts", "manager")).status).toBe(201);
    expect((await t.call("GET", "/shifts/current", "manager")).body.shift).not.toBeNull();
    expect((await t.call("GET", "/admin/summary", "manager")).status).toBe(200);
    // reception keeps the desk
    expect((await t.call("GET", "/reception/today", "reception")).status).toBe(200);
    expect((await t.call("POST", "/subscriptions", "reception", { planId: t.plans.daily.id, startDate: "2027-01-05", userId: "bob", acceptContract: true })).status).toBe(201);
  });

  it("a manager cannot change a booking (cancel, extend, restore are desk or owner actions)", async () => {
    const t = await setup();
    const room = t.space("R1");
    const b = await t.call("POST", "/bookings", "alice", {
      kind: "room", spaceId: room.id, startsAt: "2027-01-07T10:00:00+02:00", endsAt: "2027-01-07T11:00:00+02:00", attendees: 2, paymentMethod: "cash",
    });
    expect(b.status).toBe(201);
    expect((await t.call("PATCH", `/bookings/${b.body.id}`, "manager", { action: "cancel" })).status).toBe(403);
    expect((await t.call("PATCH", `/bookings/${b.body.id}`, "reception", { action: "cancel", reason: "called to cancel" })).status).toBe(200);
  });

  it("the strikes list carries the member's name and photo", async () => {
    const t = await setup();
    expect((await t.call("POST", "/admin/users/bob/strikes", "manager", { note: "seen sharing" })).status).toBe(201);
    const list = await t.call("GET", "/admin/strikes?status=pending", "manager");
    expect(list.body[0]).toMatchObject({ userId: "bob", user: { id: "bob", name: "Bob", photoKey: null }, accessEventAt: null });
  });
});
