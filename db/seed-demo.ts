// DEV ONLY: demo accounts to try the pages. `pnpm db:demo`. Safe to run again (existing rows are left as they are).
import "dotenv/config";
import { hashPassword } from "better-auth/crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, pool } from "./client";
import * as s from "./schema";

export const DEMO_PASSWORD = "Demo@2026";

const accounts = [
  { id: "demo-manager", name: "مدير تجريبي", email: "manager@demo.ly", phone: "+218910000001", role: "manager", verified: true },
  { id: "demo-reception", name: "استقبال تجريبي", email: "reception@demo.ly", phone: "+218910000002", role: "reception", verified: true },
  { id: "demo-member", name: "مشترك تجريبي", email: "member@demo.ly", phone: "+218910000003", role: "subscriber", verified: true },
  { id: "demo-visitor", name: "زائر تجريبي", email: "visitor@demo.ly", phone: "+218910000004", role: "subscriber", verified: true },
  { id: "demo-new", name: "حساب جديد غير مؤكد", email: "new@demo.ly", phone: null, role: "subscriber", verified: false },
] as const;

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Demo accounts are for development only.");
  const hash = await hashPassword(DEMO_PASSWORD);
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.actor_id', '', true)`);
    for (const a of accounts) {
      await tx.insert(s.user).values({
        id: a.id, name: a.name, email: a.email, emailVerified: a.verified, role: a.role,
        phoneNumber: a.phone, phoneNumberVerified: a.verified && !!a.phone,
      }).onConflictDoNothing();
      await tx.insert(s.account).values({ id: `${a.id}-credential`, accountId: a.id, providerId: "credential", userId: a.id, password: hash })
        .onConflictDoNothing();
    }

    // The member gets an active monthly plan from today (as if paid at the desk), so seat booking and print work.
    const [existing] = await tx.select({ id: s.subscriptions.id }).from(s.subscriptions).where(eq(s.subscriptions.userId, "demo-member"));
    const [plan] = await tx.select().from(s.plans).where(and(eq(s.plans.kind, "monthly"), eq(s.plans.active, true))).orderBy(desc(s.plans.price)).limit(1);
    const [contract] = await tx.select({ id: s.contractVersions.id }).from(s.contractVersions).orderBy(desc(s.contractVersions.version)).limit(1);
    if (!existing && plan) {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      await tx.insert(s.subscriptions).values({
        userId: "demo-member", planId: plan.id, startsAt: start, endsAt: new Date(start.getTime() + plan.durationDays * 86_400_000),
        status: "active", pricePaid: plan.price, printPagesQuota: plan.printPagesQuota, roomMinutesQuota: plan.roomMinutesQuota,
        contractVersionId: contract?.id ?? null, contractAcceptedAt: contract ? new Date() : null,
      });
    }
  });

  console.table(accounts.map((a) => ({ email: a.email, role: a.role, verified: a.verified })));
  console.log(`Password for all demo accounts: ${DEMO_PASSWORD}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
