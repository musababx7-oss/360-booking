// DEV ONLY: test accounts to try the pages. `pnpm db:demo`. Safe to run again.
// 1. Retires the old demo accounts (*@demo.ly): their history stays (bookings, payments and photos can never be
//    deleted), but their sessions and passwords are removed, the email is renamed and the account is suspended,
//    so nobody can sign in with them again.
// 2. Creates one test account per role, all with the password in TEST_ACCOUNTS_PASSWORD (.env, never in the code).
import "dotenv/config";
import { hashPassword } from "better-auth/crypto";
import { and, desc, eq, like, sql } from "drizzle-orm";
import { db, pool } from "./client";
import * as s from "./schema";

const accounts = [
  { id: "test-manager", name: "مدير الاختبار", email: "manager@test.ly", phone: "+218911000001", role: "manager", verified: true },
  { id: "test-reception", name: "استقبال الاختبار", email: "reception@test.ly", phone: "+218911000002", role: "reception", verified: true },
  { id: "test-member", name: "مشترك الاختبار", email: "member@test.ly", phone: "+218911000003", role: "subscriber", verified: true },
] as const;

async function retireOldDemo() {
  const old = await db.select({ id: s.user.id, email: s.user.email }).from(s.user).where(like(s.user.email, "%@demo.ly"));
  for (const u of old) {
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.actor_id', '', true)`);
      await tx.delete(s.session).where(eq(s.session.userId, u.id));
      await tx.delete(s.account).where(eq(s.account.userId, u.id));
      await tx.update(s.user).set({
        email: `retired+${u.id}@invalid.local`, phoneNumber: null, phoneNumberVerified: false, emailVerified: false,
        status: "suspended", suspendedUntil: new Date("2999-12-31T00:00:00Z"), name: "حساب اختبار قديم (معطّل)",
      }).where(eq(s.user.id, u.id));
    });
  }
  return old.length;
}

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Test accounts are for development only.");
  const password = process.env.TEST_ACCOUNTS_PASSWORD;
  if (!password || password.length < 10) throw new Error("Set TEST_ACCOUNTS_PASSWORD (10+ characters) in .env first.");
  const retired = await retireOldDemo();
  const hash = await hashPassword(password);
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.actor_id', '', true)`);
    for (const a of accounts) {
      await tx.insert(s.user).values({
        id: a.id, name: a.name, email: a.email, emailVerified: a.verified, role: a.role,
        phoneNumber: a.phone, phoneNumberVerified: a.verified && !!a.phone,
      }).onConflictDoNothing();
      await tx.insert(s.account).values({ id: `${a.id}-credential`, accountId: a.id, providerId: "credential", userId: a.id, password: hash })
        .onConflictDoUpdate({ target: s.account.id, set: { password: hash } });
    }
    // The member gets an active monthly plan from today (as if paid at the desk), so seat booking and print work.
    const [existing] = await tx.select({ id: s.subscriptions.id }).from(s.subscriptions).where(eq(s.subscriptions.userId, "test-member"));
    const [plan] = await tx.select().from(s.plans).where(and(eq(s.plans.kind, "monthly"), eq(s.plans.active, true))).orderBy(desc(s.plans.price)).limit(1);
    const [contract] = await tx.select({ id: s.contractVersions.id }).from(s.contractVersions).orderBy(desc(s.contractVersions.version)).limit(1);
    if (!existing && plan) {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      await tx.insert(s.subscriptions).values({
        userId: "test-member", planId: plan.id, startsAt: start, endsAt: new Date(start.getTime() + plan.durationDays * 86_400_000),
        status: "active", pricePaid: plan.price, printPagesQuota: plan.printPagesQuota, roomMinutesQuota: plan.roomMinutesQuota,
        contractVersionId: contract?.id ?? null, contractAcceptedAt: contract ? new Date() : null,
      });
    }
  });

  console.log(`Retired ${retired} old demo account(s).`);
  console.table(accounts.map((a) => ({ email: a.email, role: a.role, verified: a.verified })));
  console.log("Password: the value of TEST_ACCOUNTS_PASSWORD in .env");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
