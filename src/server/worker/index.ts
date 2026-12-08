// Runs the scheduled jobs with pg-boss: `pnpm worker`. One process is enough; pg-boss keeps a schedule from running twice.
import "dotenv/config";
import { PgBoss } from "pg-boss";
import { db, pool } from "@db/client";
import type { Db } from "../types";
import { featuresFromEnv } from "../lib/features";
import { reconcileDpay } from "../lib/payments";
import { jobs as baseJobs, type Job } from "./jobs";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  // R12: lost DPay webhooks are reconciled first, so money that did arrive is never expired away.
  const dpay = featuresFromEnv(process.env)?.dpay;
  const jobs: Record<string, Job> = { ...(dpay ? { "reconcile-dpay": ((d, now) => reconcileDpay(d, dpay, now)) as Job } : {}), ...baseJobs };
  const boss = new PgBoss(url);
  boss.on("error", (err) => console.error("[worker]", err));
  await boss.start();

  for (const [name, run] of Object.entries(jobs)) {
    await boss.createQueue(name);
    await boss.schedule(name, "* * * * *", null, { tz: "Africa/Tripoli" });
    await boss.work(name, async () => {
      const changed = await run(db as unknown as Db, new Date());
      if (changed) console.log(`[worker] ${name}: ${changed} row(s)`);
    });
  }
  console.log(`[worker] running: ${Object.keys(jobs).join(", ")}`);

  const stop = async () => {
    await boss.stop({ graceful: true });
    await pool.end();
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

main().catch((err) => {
  console.error("[worker] failed to start", err);
  process.exit(1);
});
