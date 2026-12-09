// Members' face photos: staff see the newest at a glance, and all of them on the member's card.
import { desc, eq, sql } from "drizzle-orm";
import * as s from "@db/schema";
import type { Db, Tx } from "../types";

/**
 * The newest photo key of the row's user, as a column for any select over "user".
 * Written with the table name: Drizzle leaves single-table columns unqualified, and a bare "id" here would mean the photo's id.
 */
export const latestPhotoKey = () =>
  sql<string | null>`(select p.key from user_photos p where p.user_id = "user"."id" order by p.created_at desc, p.id desc limit 1)`;

/** All photo keys of a user, newest first. */
export async function photoKeys(q: Db | Tx, userId: string) {
  const rows = await q.select({ key: s.userPhotos.key }).from(s.userPhotos)
    .where(eq(s.userPhotos.userId, userId)).orderBy(desc(s.userPhotos.createdAt), desc(s.userPhotos.id));
  return rows.map((r) => r.key);
}

/** Whether the user has sent at least one photo (needed before their phone can be activated). */
export async function hasPhoto(q: Db | Tx, userId: string) {
  const [r] = await q.select({ id: s.userPhotos.id }).from(s.userPhotos).where(eq(s.userPhotos.userId, userId)).limit(1);
  return !!r;
}
