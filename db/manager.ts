// Creates the manager account for a real site: the first manager, or a new password for an existing one.
// Reception accounts are made by the manager in /admin/staff; members sign up themselves.
import { hashPassword } from "better-auth/crypto";
import { eq, sql } from "drizzle-orm";
import type { Db } from "../src/server/types";
import * as s from "./schema";
import { weakSeedPassword } from "./seed-guard";

export async function createManager(db: Db, i: { email: string; name: string; password: string }) {
  const email = i.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("MANAGER_EMAIL is not a valid email address.");
  const name = i.name.trim();
  if (!name) throw new Error("The manager's name is empty.");
  const weak = weakSeedPassword(i.password);
  if (weak) throw new Error(`MANAGER_PASSWORD ${weak}.`);
  const hash = await hashPassword(i.password);

  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.actor_id', '', true)`);
    const [existing] = await tx.select({ id: s.user.id, role: s.user.role }).from(s.user).where(eq(s.user.email, email)).for("update");
    if (existing && existing.role !== "manager") throw new Error(`${email} already belongs to a ${existing.role} account.`);
    const id = existing?.id ?? `manager-${crypto.randomUUID()}`;
    if (!existing) await tx.insert(s.user).values({ id, name, email, emailVerified: true, role: "manager" });
    await tx.insert(s.account).values({ id: `${id}-credential`, accountId: id, providerId: "credential", userId: id, password: hash })
      .onConflictDoUpdate({ target: s.account.id, set: { password: hash } });
    // A new password ends every session the old one opened.
    if (existing) await tx.delete(s.session).where(eq(s.session.userId, id));
    return { id, email, created: !existing };
  });
}
