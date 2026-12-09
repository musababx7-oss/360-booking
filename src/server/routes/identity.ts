// Who is who at the door: the member's own face photos and the reception search. No national ID is kept (user's decision, 2026-12-09).
// Photos are append-only: the member sends one, may add more, can never change or remove one, and never sees them; staff do.
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { createRoute, z } from "@hono/zod-openapi";
import { count, eq, ilike, or, sql } from "drizzle-orm";
import * as s from "@db/schema";
import { ApiError } from "../lib/errors";
import { features } from "../lib/features";
import { latestPhotoKey } from "../lib/photos";
import { errors, json, router } from "../lib/router";
import { withActor } from "../lib/tx";
import { requireRole } from "../middleware/auth";
import type { Db, Tx } from "../types";

const staffOnly = [requireRole("reception")]; // searching members is a desk job
const MAX_PHOTO = 2 * 1024 * 1024;
/** Enough for a new haircut or glasses, without turning the account into a photo album. */
export const MAX_PHOTOS = 5;

/** The image type from its first bytes; the declared content type must match. */
function imageType(b: Buffer): "png" | "jpg" | "webp" | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
}
const DECLARED: Record<string, "png" | "jpg" | "webp"> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const MIME = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" } as const;

const PhotoKeyParam = z.object({ key: z.string().openapi({ param: { name: "key", in: "path" } }) });
const SearchQuery = z.object({ q: z.string().trim().min(2).max(100).openapi({ param: { name: "q", in: "query" } }) });
const PhotoCount = z.object({ count: z.int(), max: z.int() }).openapi("PhotoCount");
const UserHit = z.object({
  id: z.string(), name: z.string(), email: z.string(), phoneNumber: z.string().nullable(),
  photoKey: z.string().nullable().openapi({ description: "The newest photo" }), status: z.enum(["active", "suspended"]), hasActiveDevice: z.boolean(),
}).openapi("UserHit");

async function photoCount(db: Db | Tx, userId: string) {
  const [r] = await db.select({ n: count() }).from(s.userPhotos).where(eq(s.userPhotos.userId, userId));
  return r.n;
}

export const identityRoutes = router()
  .openapi(
    createRoute({ method: "post", path: "/me/photos", tags: ["Identity"],
      summary: "Send a face photo for reception (raw JPEG, PNG or WebP body, at most 2 MB). It cannot be changed or removed later",
      middleware: [requireRole()], responses: { 201: json(PhotoCount, "Added"), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const f = features(c);
      const declared = DECLARED[(c.req.header("content-type") ?? "").split(";")[0].trim().toLowerCase()];
      const bytes = Buffer.from(await c.req.arrayBuffer());
      if (bytes.length > MAX_PHOTO) throw new ApiError(422, "bad_image", "The photo must be at most 2 MB.");
      const kind = imageType(bytes);
      if (!declared || kind !== declared) throw new ApiError(422, "bad_image", "Send a JPEG, PNG or WebP image.");
      const key = `${randomUUID()}.${kind}`;
      const n = await withActor(c.get("db"), me.id, async (tx) => {
        // Lock the member's row so two uploads at once cannot pass the limit together.
        await tx.select({ id: s.user.id }).from(s.user).where(eq(s.user.id, me.id)).for("update");
        const have = await photoCount(tx, me.id);
        if (have >= MAX_PHOTOS) throw new ApiError(422, "photo_limit", `At most ${MAX_PHOTOS} photos.`, { max: MAX_PHOTOS });
        await fs.mkdir(f.photoDir, { recursive: true });
        await fs.writeFile(path.join(f.photoDir, key), bytes);
        await tx.insert(s.userPhotos).values({ userId: me.id, key });
        return have + 1;
      });
      return c.json({ count: n, max: MAX_PHOTOS }, 201);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/me/photos/count", tags: ["Identity"], summary: "How many photos I have sent (never the photos themselves)",
      middleware: [requireRole()], responses: { 200: json(PhotoCount), ...errors } }),
    async (c) => c.json({ count: await photoCount(c.get("db"), c.get("user")!.id), max: MAX_PHOTOS }, 200),
  )
  .openapi(
    createRoute({ method: "get", path: "/photos/{key}", tags: ["Identity"], summary: "A member's photo (reception and manager only)",
      middleware: [requireRole("reception", "manager")], request: { params: PhotoKeyParam },
      responses: { 200: { description: "The image", content: { "image/*": { schema: z.any() } } }, ...errors } }),
    async (c) => {
      const f = features(c);
      const { key } = c.req.valid("param");
      if (!/^[0-9a-f-]{36}\.(png|jpg|webp)$/.test(key)) throw new ApiError(404, "not_found", "Photo not found.");
      const [row] = await c.get("db").select({ id: s.userPhotos.id }).from(s.userPhotos).where(eq(s.userPhotos.key, key));
      if (!row) throw new ApiError(404, "not_found", "Photo not found.");
      const file = await fs.readFile(path.join(f.photoDir, key)).catch(() => null);
      if (!file) throw new ApiError(404, "not_found", "Photo not found.");
      const ext = key.split(".").pop() as keyof typeof MIME;
      return c.body(new Uint8Array(file), 200, { "content-type": MIME[ext], "cache-control": "private, max-age=300" });
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/reception/users", tags: ["Identity"], summary: "Find a person by name, email or phone (at least 2 characters)",
      middleware: staffOnly, request: { query: SearchQuery }, responses: { 200: json(z.array(UserHit)), ...errors } }),
    async (c) => {
      const { q } = c.req.valid("query");
      const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      const u = s.user;
      const hits = await c.get("db").select({
        id: u.id, name: u.name, email: u.email, phoneNumber: u.phoneNumber, photoKey: latestPhotoKey(), status: u.status,
        hasActiveDevice: sql<boolean>`exists (select 1 from attendance_devices d where d.user_id = "user"."id" and d.revoked_at is null)`,
      }).from(u).where(or(ilike(u.name, like), ilike(u.email, like), ilike(u.phoneNumber, like))).orderBy(u.name).limit(20);
      return c.json(hits, 200);
    },
  );
