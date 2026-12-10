// pnpm db:manager: creating the manager account for a real site.
import { verifyPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as s from "@db/schema";
import { createManager } from "@db/manager";
import { setup } from "./harness";

const input = { email: "Boss@360Space.ly", name: "Salma", password: "a-long-secret-1" };

describe("createManager", () => {
  it("creates a manager that signs in by email and password", async () => {
    const t = await setup();
    const r = await createManager(t.db, input);
    expect(r).toMatchObject({ email: "boss@360space.ly", created: true });
    const [u] = await t.db.select().from(s.user).where(eq(s.user.id, r.id));
    expect(u).toMatchObject({ role: "manager", emailVerified: true, status: "active", name: "Salma" });
    const [a] = await t.db.select().from(s.account).where(eq(s.account.userId, r.id));
    expect(a.providerId).toBe("credential");
    expect(await verifyPassword({ hash: a.password!, password: input.password })).toBe(true);
  });

  it("run again, it sets the new password and ends the old sessions, with no second account", async () => {
    const t = await setup();
    const first = await createManager(t.db, input);
    await t.db.insert(s.session).values({ id: "sess-1", token: "tok-1", userId: first.id, expiresAt: new Date(Date.now() + 3_600_000) });
    const again = await createManager(t.db, { ...input, password: "another-secret-2" });
    expect(again).toMatchObject({ id: first.id, created: false });
    expect(await t.db.select().from(s.user).where(eq(s.user.email, "boss@360space.ly"))).toHaveLength(1);
    const [a] = await t.db.select().from(s.account).where(eq(s.account.userId, first.id));
    expect(await verifyPassword({ hash: a.password!, password: "another-secret-2" })).toBe(true);
    expect(await t.db.select().from(s.session).where(eq(s.session.userId, first.id))).toHaveLength(0);
  });

  it("refuses a weak or placeholder password, a bad email, and an email that is not a manager's", async () => {
    const t = await setup();
    await expect(createManager(t.db, { ...input, password: "short" })).rejects.toThrow(/shorter/);
    await expect(createManager(t.db, { ...input, password: "change-me-dev-only" })).rejects.toThrow(/placeholder/);
    await expect(createManager(t.db, { ...input, email: "nope" })).rejects.toThrow(/valid email/);
    await expect(createManager(t.db, { ...input, name: "  " })).rejects.toThrow(/name/);
    await t.db.insert(s.user).values({ id: "member-x", name: "Member", email: "member@test.ly", role: "subscriber" });
    await expect(createManager(t.db, { ...input, email: "member@test.ly" })).rejects.toThrow(/already belongs to a subscriber/);
    expect(await t.db.select().from(s.user).where(eq(s.user.email, "boss@360space.ly"))).toHaveLength(0);
  });
});
