// National ID (sealed, shown in full only to the manager and the owner, every full view audited), ID photo, user search.
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { createRoute, z } from "@hono/zod-openapi";
import { and, eq, ilike, or, sql } from "drizzle-orm";
import * as s from "@db/schema";
import { hmac, open, seal } from "../lib/crypto";
import { ApiError } from "../lib/errors";
import { features } from "../lib/features";
import { body, errors, json, router } from "../lib/router";
import { withActor } from "../lib/tx";
import { requireRole } from "../middleware/auth";
import type { Tx } from "../types";
import { UserIdParam } from "../validation/payments";

const staffOnly = [requireRole("reception")]; // recording identity and searching members is a desk job
// Only the manager may correct an ID already on file (R10), so this one route stays open to the manager.
const setIdentity = [requireRole("reception", "manager")];
const MAX_PHOTO = 2 * 1024 * 1024;

/** Keyed hash of a national ID, so the same number cannot sit on two accounts without storing it in the clear (R10). */
export const nationalIdHash = (key: Buffer, nationalId: string) =>
  hmac(hmac(key, Buffer.from("national-id-hmac")), Buffer.from(nationalId)).toString("hex");

async function audit(tx: Tx, actorId: string, entityId: string, action: "update" | "view_national_id", after: Record<string, unknown> | null) {
  await tx.insert(s.auditLog).values({ actorId, entity: "user", entityId, action, after });
}

/** The image type from its first bytes; the declared content type must match. */
function imageType(b: Buffer): "png" | "jpg" | "webp" | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
}
const DECLARED: Record<string, "png" | "jpg" | "webp"> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const MIME = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" } as const;

const NationalId = z.object({ nationalId: z.string().regex(/^[0-9]{12}$/, "Exactly 12 digits") }).openapi("NationalIdInput");
const NationalIdView = z.object({ nationalId: z.string().nullable(), last4: z.string() }).openapi("NationalIdView");
const PhotoKeyParam = z.object({ key: z.string().openapi({ param: { name: "key", in: "path" } }) });
const SearchQuery = z.object({ q: z.string().trim().min(2).max(100).openapi({ param: { name: "q", in: "query" } }) });
const UserHit = z.object({
  id: z.string(), name: z.string(), email: z.string(), phoneNumber: z.string().nullable(), nationalIdLast4: z.string().nullable(),
  photoKey: z.string().nullable(), status: z.enum(["active", "suspended"]), hasActiveDevice: z.boolean(),
}).openapi("UserHit");

export const identityRoutes = router()
  .openapi(
    createRoute({ method: "get", path: "/users/{id}/national-id", tags: ["Identity"],
      summary: "The national ID: in full for the manager or the owner (audited), the last 4 digits for reception",
      middleware: [requireRole()], request: { params: UserIdParam }, responses: { 200: json(NationalIdView), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const { id } = c.req.valid("param");
      const staff = me.role === "reception" || me.role === "manager";
      if (!staff && me.id !== id) throw new ApiError(404, "not_found", "User not found.");
      const result = await withActor(c.get("db"), me.id, async (tx) => {
        const [u] = await tx.select({ enc: s.user.nationalIdEnc, last4: s.user.nationalIdLast4 }).from(s.user).where(eq(s.user.id, id));
        if (!u) throw new ApiError(404, "not_found", "User not found.");
        if (!u.enc || !u.last4) throw new ApiError(404, "not_set", "No national ID is on file.");
        if (me.role === "reception") return { nationalId: null, last4: u.last4 };
        const nationalId = open(features(c).encryptionKey, Buffer.from(u.enc), id).toString("utf8");
        await audit(tx, me.id, id, "view_national_id", null);
        return { nationalId, last4: u.last4 };
      });
      return c.json(result, 200);
    },
  )
  .openapi(
    createRoute({ method: "put", path: "/reception/users/{id}/identity", tags: ["Identity"],
      summary: "Set the national ID after checking the card. Reception sets it once; only the manager changes it",
      middleware: setIdentity, request: { params: UserIdParam, ...body(NationalId) }, responses: { 200: json(z.object({ last4: z.string() })), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const f = features(c);
      const { id } = c.req.valid("param");
      const { nationalId } = c.req.valid("json");
      const last4 = nationalId.slice(-4);
      await withActor(c.get("db"), me.id, async (tx) => {
        const [u] = await tx.select({ enc: s.user.nationalIdEnc }).from(s.user).where(eq(s.user.id, id)).for("update");
        if (!u) throw new ApiError(404, "not_found", "User not found.");
        if (u.enc && me.role !== "manager") throw new ApiError(409, "already_set", "Only the manager can change a national ID.");
        const hash = nationalIdHash(f.encryptionKey, nationalId);
        const [taken] = await tx.select({ id: s.user.id }).from(s.user).where(and(eq(s.user.nationalIdHmac, hash), sql`${s.user.id} <> ${id}`));
        if (taken) throw new ApiError(409, "national_id_in_use", "This national ID is already on another account.");
        await tx.update(s.user).set({ nationalIdEnc: seal(f.encryptionKey, nationalId, id), nationalIdLast4: last4, nationalIdHmac: hash })
          .where(eq(s.user.id, id));
        await audit(tx, me.id, id, "update", { national_id_last4: last4 });
      });
      return c.json({ last4 }, 200);
    },
  )
  .openapi(
    createRoute({ method: "put", path: "/reception/users/{id}/photo", tags: ["Identity"],
      summary: "Upload the ID photo shown at check-in: the raw image (JPEG, PNG or WebP, at most 2 MB) as the body",
      middleware: staffOnly, request: { params: UserIdParam }, responses: { 200: json(z.object({ photoKey: z.string() })), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const f = features(c);
      const { id } = c.req.valid("param");
      const declared = DECLARED[(c.req.header("content-type") ?? "").split(";")[0].trim().toLowerCase()];
      const bytes = Buffer.from(await c.req.arrayBuffer());
      if (bytes.length > MAX_PHOTO) throw new ApiError(422, "bad_image", "The photo must be at most 2 MB.");
      const kind = imageType(bytes);
      if (!declared || kind !== declared) throw new ApiError(422, "bad_image", "Send a JPEG, PNG or WebP image.");
      const photoKey = `${randomUUID()}.${kind}`;
      await withActor(c.get("db"), me.id, async (tx) => {
        const [u] = await tx.select({ id: s.user.id }).from(s.user).where(eq(s.user.id, id)).for("update");
        if (!u) throw new ApiError(404, "not_found", "User not found.");
        await fs.mkdir(f.photoDir, { recursive: true });
        await fs.writeFile(path.join(f.photoDir, photoKey), bytes);
        await tx.update(s.user).set({ photoKey }).where(eq(s.user.id, id));
        await audit(tx, me.id, id, "update", { photo_key: photoKey }); // R10: every photo change is recorded
      });
      return c.json({ photoKey }, 200);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/photos/{key}", tags: ["Identity"], summary: "An ID photo (staff, or the person in it)",
      middleware: [requireRole()], request: { params: PhotoKeyParam },
      responses: { 200: { description: "The image", content: { "image/*": { schema: z.any() } } }, ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const f = features(c);
      const { key } = c.req.valid("param");
      if (!/^[0-9a-f-]{36}\.(png|jpg|webp)$/.test(key)) throw new ApiError(404, "not_found", "Photo not found.");
      const [owner] = await c.get("db").select({ id: s.user.id }).from(s.user).where(eq(s.user.photoKey, key));
      const staff = me.role === "reception" || me.role === "manager";
      if (!owner || (!staff && owner.id !== me.id)) throw new ApiError(404, "not_found", "Photo not found.");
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
        id: u.id, name: u.name, email: u.email, phoneNumber: u.phoneNumber, nationalIdLast4: u.nationalIdLast4, photoKey: u.photoKey,
        status: u.status,
        hasActiveDevice: sql<boolean>`exists (select 1 from attendance_devices d where d.user_id = "user"."id" and d.revoked_at is null)`,
      }).from(u).where(or(ilike(u.name, like), ilike(u.email, like), ilike(u.phoneNumber, like))).orderBy(u.name).limit(20);
      return c.json(hits, 200);
    },
  );

