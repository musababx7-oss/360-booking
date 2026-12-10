// The manager creates and looks after reception accounts.
import { verifyPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as s from "@db/schema";
import { setup } from "./harness";

const body = { name: "Salma", email: "Salma@Test.ly", password: "first-pass-1" };

describe("reception accounts", () => {
  it("the manager creates one; it signs in with the password they set and has the reception role", async () => {
    const t = await setup();
    const r = await t.call("POST", "/admin/staff", "manager", body);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ name: "Salma", email: "salma@test.ly", status: "active" });
    const [u] = await t.db.select().from(s.user).where(eq(s.user.id, r.body.id));
    expect(u).toMatchObject({ role: "reception", emailVerified: true });
    const [a] = await t.db.select().from(s.account).where(eq(s.account.userId, r.body.id));
    expect(a.providerId).toBe("credential");
    expect(await verifyPassword({ hash: a.password!, password: body.password })).toBe(true);
    expect((await t.call("GET", "/admin/staff", "manager")).body.map((x: { id: string }) => x.id)).toContain(r.body.id);
  });

  it("only the manager; a member or reception cannot create, list, reset or switch off", async () => {
    const t = await setup();
    for (const who of ["reception", "alice"]) {
      expect((await t.call("POST", "/admin/staff", who, body)).status).toBe(403);
      expect((await t.call("GET", "/admin/staff", who)).status).toBe(403);
      expect((await t.call("POST", "/admin/staff/reception/password", who, { password: "another-pass-1" })).status).toBe(403);
      expect((await t.call("PATCH", "/admin/staff/reception", who, { active: false })).status).toBe(403);
    }
    expect((await t.call("POST", "/admin/staff", undefined, body)).status).toBe(401);
  });

  it("refuses a duplicate email, a short password and a bad email", async () => {
    const t = await setup();
    expect((await t.call("POST", "/admin/staff", "manager", body)).status).toBe(201);
    expect((await t.call("POST", "/admin/staff", "manager", { ...body, email: "SALMA@test.ly" })).status).toBe(409);
    await t.db.insert(s.user).values({ id: "erin", name: "Erin", email: "erin@member.ly" });
    expect((await t.call("POST", "/admin/staff", "manager", { ...body, email: "erin@member.ly" })).status).toBe(409); // a member's email
    expect((await t.call("POST", "/admin/staff", "manager", { ...body, email: "new@test.ly", password: "short" })).status).toBe(422);
    expect((await t.call("POST", "/admin/staff", "manager", { ...body, email: "nope" })).status).toBe(422);
  });

  it("the manager sets a new password and the person is signed out everywhere", async () => {
    const t = await setup();
    const id = (await t.call("POST", "/admin/staff", "manager", body)).body.id;
    await t.db.insert(s.session).values({ id: "s1", token: "t1", userId: id, expiresAt: new Date("2030-01-01") });
    expect((await t.call("POST", `/admin/staff/${id}/password`, "manager", { password: "second-pass-2" })).status).toBe(200);
    const [a] = await t.db.select().from(s.account).where(eq(s.account.userId, id));
    expect(await verifyPassword({ hash: a.password!, password: "second-pass-2" })).toBe(true);
    expect(await verifyPassword({ hash: a.password!, password: body.password })).toBe(false);
    expect(await t.db.select().from(s.session).where(eq(s.session.userId, id))).toHaveLength(0);
  });

  it("switching off refuses every request and signs out; switching on restores it", async () => {
    const t = await setup();
    const id = (await t.call("POST", "/admin/staff", "manager", body)).body.id;
    await t.db.insert(s.session).values({ id: "s1", token: "t1", userId: id, expiresAt: new Date("2030-01-01") });
    const off = await t.call("PATCH", `/admin/staff/${id}`, "manager", { active: false });
    expect(off.body.status).toBe("suspended");
    expect((await t.call("GET", "/me", id)).status).toBe(403);
    expect(await t.db.select().from(s.session).where(eq(s.session.userId, id))).toHaveLength(0);
    expect((await t.call("PATCH", `/admin/staff/${id}`, "manager", { active: true })).body.status).toBe("active");
    expect((await t.call("GET", "/me", id)).status).toBe(200);
  });

  it("members and the manager are not reachable through these routes", async () => {
    const t = await setup();
    for (const id of ["alice", "manager"]) {
      expect((await t.call("POST", `/admin/staff/${id}/password`, "manager", { password: "second-pass-2" })).status).toBe(404);
      expect((await t.call("PATCH", `/admin/staff/${id}`, "manager", { active: false })).status).toBe(404);
    }
    expect((await t.call("GET", "/admin/staff", "manager")).body.map((x: { id: string }) => x.id)).toEqual(["reception"]);
  });
});
