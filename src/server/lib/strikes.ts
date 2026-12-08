// Sharing strikes: warning, then suspension, then termination. Only a confirmed strike has an effect.
import { and, eq, gte, isNotNull, sql } from "drizzle-orm";
import * as s from "@db/schema";
import type { Tx } from "../types";

export type StrikeLevel = "warning" | "suspension" | "termination";
export const levelFor = (n: number): StrikeLevel => (n <= 1 ? "warning" : n === 2 ? "suspension" : "termination");

/** Confirmed strikes that still count at `now` (younger than strike_expiry_days, or all when it is null). */
export async function countingStrikes(tx: Tx, userId: string, now: Date, exceptId?: string) {
  const [settings] = await tx.select({ days: s.settings.strikeExpiryDays }).from(s.settings);
  const since = settings?.days ? new Date(now.getTime() - settings.days * 86_400_000) : null;
  const [row] = await tx.select({ n: sql<number>`count(*)::int` }).from(s.sharingStrikes).where(and(
    eq(s.sharingStrikes.userId, userId),
    isNotNull(s.sharingStrikes.confirmedAt),
    since ? gte(s.sharingStrikes.confirmedAt, since) : undefined,
    exceptId ? sql`${s.sharingStrikes.id} <> ${exceptId}` : undefined,
  ));
  return row.n;
}

/**
 * Records an unconfirmed strike. The user row is locked first, so two strikes at once are counted one after the other (R9).
 * `level` is a placeholder: what the strike would be if confirmed now. It is recomputed on confirm.
 */
export async function recordStrike(tx: Tx, o: { userId: string; now: Date; accessEventId?: string | null; note?: string | null; createdBy: string | null }) {
  await tx.select({ id: s.user.id }).from(s.user).where(eq(s.user.id, o.userId)).for("update");
  const level = levelFor((await countingStrikes(tx, o.userId, o.now)) + 1);
  const [row] = await tx.insert(s.sharingStrikes).values({
    userId: o.userId, level, accessEventId: o.accessEventId ?? null, note: o.note ?? null, createdBy: o.createdBy,
  }).returning();
  return row;
}
