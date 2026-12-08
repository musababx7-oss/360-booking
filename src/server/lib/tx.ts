import { sql } from "drizzle-orm";
import type { Db, Tx } from "../types";

/** Runs fn in a transaction with app.actor_id set, so the audit triggers record who did it. */
export function withActor<T>(db: Db, actorId: string | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.actor_id', ${actorId ?? ""}, true)`);
    return fn(tx);
  });
}
