// Idempotent: run it again and existing rows are left as they are, so manager edits survive.
import { hashPassword } from "better-auth/crypto";
import { sql } from "drizzle-orm";
import { db, pool } from "./client";
import * as s from "./schema";
import * as data from "./seed-data";
import { weakSeedPassword } from "./seed-guard";

async function main() {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.actor_id', '', true)`);

    await tx.insert(s.plans).values([...data.plans]).onConflictDoNothing();

    await tx
      .insert(s.contractVersions)
      .values({ version: 1, body: data.contractV1, effectiveFrom: new Date().toISOString().slice(0, 10) })
      .onConflictDoNothing();

    const pad = (n: number) => String(n).padStart(2, "0");
    await tx
      .insert(s.spaces)
      .values([
        ...Array.from({ length: data.seatCount }, (_, i) => ({ kind: "seat" as const, name: `مقعد ${pad(i + 1)}` })),
        ...Array.from({ length: data.deskCount }, (_, i) => ({ kind: "desk" as const, name: `مكتب ${pad(i + 1)}` })),
        ...data.rooms.map((r) => ({ kind: "room" as const, ...r })),
      ])
      .onConflictDoNothing();

    await tx
      .insert(s.lockers)
      .values(Array.from({ length: data.lockerCount }, (_, i) => ({ number: `L${pad(i + 1)}` })))
      .onConflictDoNothing();

    await tx.insert(s.settings).values(data.settings).onConflictDoNothing();
    await tx.insert(s.openingHours).values(data.openingHours).onConflictDoNothing();
    await tx.insert(s.refundTiers).values([...data.refundTiers]).onConflictDoNothing();

    await tx
      .insert(s.checkinPoints)
      .values({ name: "مكتب الاستقبال", tagUid: data.receptionTagUid })
      .onConflictDoNothing();

    const password = process.env.SEED_STAFF_PASSWORD;
    const weak = weakSeedPassword(password);
    if (weak) {
      console.warn(`SEED_STAFF_PASSWORD ${weak}: staff accounts were skipped.`);
    } else {
      const hash = await hashPassword(password!);
      for (const u of data.staff) {
        await tx
          .insert(s.user)
          .values({ id: u.id, name: u.name, email: u.email, emailVerified: true, role: u.role })
          .onConflictDoNothing();
        await tx
          .insert(s.account)
          .values({ id: `${u.id}-credential`, accountId: u.id, providerId: "credential", userId: u.id, password: hash })
          .onConflictDoNothing();
      }
    }
  });

  const counts = await db.execute(sql`
    SELECT
      (SELECT count(*) FROM plans) AS plans,
      (SELECT count(*) FROM spaces WHERE kind = 'seat') AS seats,
      (SELECT count(*) FROM spaces WHERE kind = 'desk') AS desks,
      (SELECT count(*) FROM spaces WHERE kind = 'room') AS rooms,
      (SELECT count(*) FROM lockers) AS lockers,
      (SELECT count(*) FROM opening_hours) AS opening_hours,
      (SELECT count(*) FROM refund_tiers) AS refund_tiers,
      (SELECT count(*) FROM "user" WHERE role IN ('manager', 'reception')) AS staff,
      (SELECT count(*) FROM audit_log) AS audit_rows`);
  console.table(counts.rows);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
