// Attendance: phone activation (passkey), check-in points, NFC and QR check-in, offline sync, manual check-in, visits review.
import { randomUUID } from "node:crypto";
import { createRoute, z } from "@hono/zod-openapi";
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { and, asc, desc, eq, gt, isNotNull, isNull, lt, sql } from "drizzle-orm";
import * as s from "@db/schema";
import { hasPhoto } from "../lib/photos";
import { admit, knownEvent, recordRefusal, storeDenied, takeAttempt, type AdmitInput } from "../lib/attendance";
import { newToken, open, seal, sha256 } from "../lib/crypto";
import { ApiError, pgError } from "../lib/errors";
import { features, type FeatureDeps } from "../lib/features";
import { makeQr, parseQr, qrStep, qrValid } from "../lib/qr";
import { body, errors, json, router } from "../lib/router";
import { isSuspended, localDate } from "../lib/rules";
import { recordStrike } from "../lib/strikes";
import { verifySun } from "../lib/sun";
import { withActor } from "../lib/tx";
import { requireRole, requireSignedInMaySuspended } from "../middleware/auth";
import type { Db, SessionUser } from "../types";
import { IdParam } from "../validation/common";
import { UserIdParam } from "../validation/payments";

const staff = [requireRole("reception")]; // desk actions are reception's (the manager cannot use the desk)
const manager = [requireRole("manager")];
const anyone = [requireRole()];
// A suspended member may still open the pass; the check-in itself refuses them (and the refusal is stored).
const signedIn = [requireSignedInMaySuspended()];
const ACTIVATION_MIN = 10;
const CHALLENGE_S = 60;

// ---------- schemas ----------
const Any = z.record(z.string(), z.unknown());
const Token = z.object({ token: z.string().min(10).max(200) });
const Uid = z.string().regex(/^[0-9A-Fa-f]{14}$/, "7-byte UID in hex").transform((v) => v.toUpperCase());
const SunKey = z.string().regex(/^[0-9A-Fa-f]{32}$/, "16-byte key in hex");
const PointCreate = z.object({ name: z.string().trim().min(1).max(100), tagUid: Uid, sunKey: SunKey }).openapi("CheckinPointCreate");
const PointPatch = z.object({
  name: z.string().trim().min(1).max(100).optional(), status: z.enum(["active", "maintenance", "removed"]).optional(), tagUid: Uid.optional(), sunKey: SunKey.optional(),
}).openapi("CheckinPointPatch");
const Point = z.object({ id: z.uuid(), name: z.string(), tagUid: z.string(), status: z.string(), lastSunCounter: z.number(), keySet: z.boolean() }).openapi("CheckinPoint");
const Tap = z.object({ picc: z.string().regex(/^[0-9A-Fa-f]{32}$/), cmac: z.string().regex(/^[0-9A-Fa-f]{16}$/) }).openapi("NfcTap");
const ChallengeAnswer = z.object({ challengeId: z.uuid(), response: Any });
const NfcCheckin = ChallengeAnswer.extend({ clientEventId: z.uuid() }).openapi("NfcCheckin");
const QrScan = z.object({ token: z.string().min(1).max(200), clientEventId: z.uuid() }).openapi("QrScan");
const Options = z.object({ challengeId: z.uuid(), options: Any });
const QrToken = z.object({ token: z.string(), step: z.number(), expiresAt: z.string() }).openapi("QrToken");
const CheckinResult = z.object({
  result: z.literal("granted"), direction: z.enum(["in", "out"]), accessEventId: z.uuid(), visitId: z.uuid().nullable(),
  bookingId: z.uuid().nullable(), subscriptionId: z.uuid().nullable(), autoBookedSeat: z.boolean(), needsReview: z.string().optional(),
  user: z.object({ id: z.string(), name: z.string(), photoKey: z.string().nullable(), passkeySynced: z.boolean().nullable() }),
}).openapi("CheckinResult");
const SyncEvent = z.object({
  clientEventId: z.uuid(), userId: z.string().min(1).max(64), direction: z.enum(["in", "out"]),
  occurredAt: z.iso.datetime({ offset: true }), reason: z.string().trim().min(1).max(300).optional(),
});
const SyncItem = z.object({
  clientEventId: z.uuid(), status: z.enum(["accepted", "duplicate", "needs_review", "rejected"]),
  accessEventId: z.uuid().optional(), visitId: z.uuid().nullable().optional(), reason: z.string().optional(),
}).openapi("SyncResult");
const Manual = z.object({
  clientEventId: z.uuid(), userId: z.string().min(1).max(64), direction: z.enum(["in", "out"]),
  reason: z.string().trim().min(1).max(300), override: z.boolean().optional(),
}).openapi("ManualCheckin");
const VisitsQuery = z.object({
  date: z.iso.date().openapi({ param: { name: "date", in: "query" } }),
  needsReview: z.enum(["true", "false"]).optional().openapi({ param: { name: "needsReview", in: "query" } }),
});
const Visit = z.object({
  visitId: z.uuid(), user: z.object({ id: z.string(), name: z.string() }), checkinAt: z.string(), checkoutAt: z.string().nullable(),
  checkoutType: z.string().nullable(), bookingId: z.uuid().nullable(), subscriptionId: z.uuid().nullable(),
  needsReview: z.boolean(), reviewReason: z.string().nullable(), reviewedAt: z.string().nullable(),
}).openapi("Visit");

// ---------- helpers ----------
const iso = (d: Date | null) => (d ? d.toISOString() : null);
const sessionOf = (me: SessionUser) => (me as SessionUser & { sessionId?: string }).sessionId ?? null;

async function activeDevice(db: Db, userId: string) {
  const [d] = await db.select().from(s.attendanceDevices)
    .where(and(eq(s.attendanceDevices.userId, userId), isNull(s.attendanceDevices.revokedAt)));
  return d ?? null;
}
const credential = (d: typeof s.attendanceDevices.$inferSelect) => ({
  id: d.passkeyCredentialId, publicKey: new Uint8Array(d.passkeyPublicKey as Uint8Array), counter: d.passkeySignCount,
  transports: (d.passkeyTransports ? d.passkeyTransports.split(",") : undefined) as never,
});
const authOptions = (f: FeatureDeps, d: typeof s.attendanceDevices.$inferSelect) => generateAuthenticationOptions({
  rpID: f.webauthn.rpID, userVerification: "required", timeout: CHALLENGE_S * 1000,
  allowCredentials: [{ id: d.passkeyCredentialId, transports: credential(d).transports }],
});

/** Checks a passkey answer against a device; on success stores the new sign count. Throws passkey_invalid. */
async function checkPasskey(db: Db, f: FeatureDeps, d: typeof s.attendanceDevices.$inferSelect, challenge: string, response: unknown) {
  let ok = false;
  let newCounter = 0;
  try {
    const v = await verifyAuthenticationResponse({
      response: response as never, expectedChallenge: challenge, expectedOrigin: f.webauthn.origin, expectedRPID: f.webauthn.rpID,
      credential: credential(d), requireUserVerification: true,
    });
    ok = v.verified;
    newCounter = v.authenticationInfo.newCounter;
  } catch { ok = false; }
  if (!ok) throw new ApiError(422, "passkey_invalid", "The passkey answer is not valid.");
  await db.update(s.attendanceDevices).set({ passkeySignCount: newCounter }).where(eq(s.attendanceDevices.id, d.id));
}

/** Uses up a challenge in its own committed statement (R5), so a failed check cannot be retried with it. */
async function useChallenge(db: Db, me: SessionUser, id: string, purpose: "checkin_nfc" | "pass_unlock", now: Date) {
  const [ch] = await db.select().from(s.attendanceChallenges).where(and(
    eq(s.attendanceChallenges.id, id), eq(s.attendanceChallenges.purpose, purpose), eq(s.attendanceChallenges.userId, me.id)));
  if (!ch || (ch.sessionId && ch.sessionId !== sessionOf(me))) throw new ApiError(404, "not_found", "Challenge not found.");
  if (ch.usedAt) throw new ApiError(409, "challenge_used", "This challenge was already used.");
  if (ch.expiresAt <= now) throw new ApiError(409, "challenge_expired", "This challenge has expired.");
  const [used] = await db.update(s.attendanceChallenges).set({ usedAt: now, expiresAt: now })
    .where(and(eq(s.attendanceChallenges.id, id), isNull(s.attendanceChallenges.usedAt))).returning({ id: s.attendanceChallenges.id });
  if (!used) throw new ApiError(409, "challenge_used", "This challenge was already used.");
  return ch;
}

async function sealedPoint(f: FeatureDeps, id: string, key: string) {
  return seal(f.encryptionKey, Buffer.from(key, "hex"), id);
}

export const attendanceRoutes = router()
  // ===================== F5: activation =====================
  .openapi(
    createRoute({ method: "post", path: "/reception/activations", tags: ["Attendance"], summary: "Start activating a member's phone (10-minute token)",
      middleware: staff, request: body(z.object({ userId: z.string().min(1).max(64) })),
      responses: { 201: json(z.object({ activationId: z.uuid(), token: z.string(), expiresAt: z.string() })), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const now = c.get("now")();
      const { userId } = c.req.valid("json");
      const db = c.get("db");
      const [u] = await db.select().from(s.user).where(eq(s.user.id, userId));
      if (!u) throw new ApiError(404, "not_found", "User not found.");
      if (!(await hasPhoto(db, userId))) throw new ApiError(422, "photo_missing", "The member must send a photo of themselves first.");
      if (isSuspended(u, now)) throw new ApiError(403, "suspended", "This account is suspended.");
      const token = newToken();
      const expiresAt = new Date(now.getTime() + ACTIVATION_MIN * 60_000);
      const [row] = await withActor(db, me.id, (tx) => tx.insert(s.attendanceChallenges).values({
        purpose: "activation", userId, staffId: me.id, tokenHash: sha256(token), challenge: "", expiresAt,
      }).returning({ id: s.attendanceChallenges.id }));
      return c.json({ activationId: row.id, token, expiresAt: expiresAt.toISOString() }, 201);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/attendance/activations/options", tags: ["Attendance"], summary: "Passkey creation options for an activation",
      middleware: anyone, request: body(Token), responses: { 200: json(Any), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const f = features(c);
      const db = c.get("db");
      const a = await activation(db, me, c.req.valid("json").token, c.get("now")());
      const current = await activeDevice(db, me.id);
      const options = await generateRegistrationOptions({
        rpName: f.webauthn.rpName, rpID: f.webauthn.rpID, userName: me.name, userID: new TextEncoder().encode(me.id),
        attestationType: "none", excludeCredentials: current ? [{ id: current.passkeyCredentialId }] : [],
        authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required" },
      });
      await db.update(s.attendanceChallenges).set({ challenge: options.challenge, sessionId: sessionOf(me) }).where(eq(s.attendanceChallenges.id, a.id));
      return c.json(options as unknown as Record<string, unknown>, 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/attendance/activations/verify", tags: ["Attendance"], summary: "Register the passkey as the active attendance device",
      middleware: anyone, request: body(Token.extend({ response: Any })),
      responses: { 201: json(z.object({ deviceId: z.uuid(), activatedAt: z.string() })), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const f = features(c);
      const db = c.get("db");
      const now = c.get("now")();
      const { token, response } = c.req.valid("json");
      const a = await activation(db, me, token, now);
      let info: Awaited<ReturnType<typeof verifyRegistrationResponse>>["registrationInfo"];
      try {
        const v = await verifyRegistrationResponse({
          response: response as never, expectedChallenge: a.challenge, expectedOrigin: f.webauthn.origin, expectedRPID: f.webauthn.rpID,
          requireUserVerification: true,
        });
        info = v.verified ? v.registrationInfo : undefined;
      } catch { info = undefined; }
      if (!a.challenge || !info) throw new ApiError(422, "passkey_invalid", "The passkey could not be verified.");
      const deviceId = randomUUID();
      await withActor(db, me.id, async (tx) => {
        const [locked] = await tx.select().from(s.attendanceChallenges).where(eq(s.attendanceChallenges.id, a.id)).for("update");
        if (locked.usedAt) throw new ApiError(409, "activation_used", "This activation was already used.");
        await tx.update(s.attendanceDevices).set({ revokedAt: now, revokedReason: "replaced" })
          .where(and(eq(s.attendanceDevices.userId, me.id), isNull(s.attendanceDevices.revokedAt)));
        await tx.insert(s.attendanceDevices).values({
          id: deviceId, userId: me.id, passkeyCredentialId: info.credential.id, passkeyPublicKey: Buffer.from(info.credential.publicKey),
          passkeySignCount: info.credential.counter, passkeyTransports: info.credential.transports?.join(",") ?? null,
          credentialBackedUp: info.credentialBackedUp, credentialDeviceType: info.credentialDeviceType,
          qrSecretEnc: seal(f.encryptionKey, Buffer.from(newToken(), "base64url"), deviceId), activatedBy: a.staffId!, activatedAt: now,
        });
        await tx.update(s.attendanceChallenges).set({ usedAt: now }).where(eq(s.attendanceChallenges.id, a.id));
      });
      return c.json({ deviceId, activatedAt: now.toISOString() }, 201);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/me/attendance-device", tags: ["Attendance"], summary: "My active attendance device",
      middleware: signedIn, responses: { 200: json(z.object({ active: z.boolean(), deviceId: z.uuid().nullable(), activatedAt: z.string().nullable() })), ...errors } }),
    async (c) => {
      const d = await activeDevice(c.get("db"), c.get("user")!.id);
      return c.json({ active: !!d, deviceId: d?.id ?? null, activatedAt: iso(d?.activatedAt ?? null) }, 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/reception/users/{id}/attendance-device/revoke", tags: ["Attendance"], summary: "Revoke a member's device (lost phone)",
      middleware: staff, request: { params: UserIdParam, ...body(z.object({ reason: z.string().trim().min(1).max(300) })) },
      responses: { 200: json(z.object({ revokedAt: z.string() })), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const now = c.get("now")();
      const { id } = c.req.valid("param");
      const { reason } = c.req.valid("json");
      const done = await withActor(c.get("db"), me.id, (tx) => tx.update(s.attendanceDevices).set({ revokedAt: now, revokedReason: reason })
        .where(and(eq(s.attendanceDevices.userId, id), isNull(s.attendanceDevices.revokedAt))).returning({ id: s.attendanceDevices.id }));
      if (!done.length) throw new ApiError(404, "no_device", "This member has no active device.");
      return c.json({ revokedAt: now.toISOString() }, 200);
    },
  )

  // ===================== S2: check-in points =====================
  .openapi(
    createRoute({ method: "get", path: "/admin/checkin-points", tags: ["Attendance"], summary: "NFC check-in points (never the key)",
      middleware: manager, responses: { 200: json(z.array(Point)), ...errors } }),
    async (c) => {
      const rows = await c.get("db").select().from(s.checkinPoints).orderBy(asc(s.checkinPoints.name));
      return c.json(rows.map((p) => ({ id: p.id, name: p.name, tagUid: p.tagUid, status: p.status, lastSunCounter: p.lastSunCounter, keySet: !!p.sunKeyEnc })), 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/admin/checkin-points", tags: ["Attendance"], summary: "Add an NFC check-in point",
      middleware: manager, request: body(PointCreate), responses: { 201: json(z.object({ id: z.uuid() })), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const f = features(c);
      const { name, tagUid, sunKey } = c.req.valid("json");
      const id = randomUUID();
      await withActor(c.get("db"), me.id, async (tx) => {
        await tx.insert(s.checkinPoints).values({ id, name, tagUid, sunKeyEnc: await sealedPoint(f, id, sunKey) });
      });
      return c.json({ id }, 201);
    },
  )
  .openapi(
    createRoute({ method: "patch", path: "/admin/checkin-points/{id}", tags: ["Attendance"], summary: "Change a check-in point; a new key or UID resets the counter",
      middleware: manager, request: { params: IdParam, ...body(PointPatch) }, responses: { 200: json(z.object({ id: z.uuid() })), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const { id } = c.req.valid("param");
      const p = c.req.valid("json");
      const sunKeyEnc = p.sunKey ? await sealedPoint(features(c), id, p.sunKey) : undefined;
      const reset = p.sunKey || p.tagUid ? { lastSunCounter: 0 } : {};
      const rows = await withActor(c.get("db"), me.id, (tx) => tx.update(s.checkinPoints)
        .set({ name: p.name, status: p.status, tagUid: p.tagUid, sunKeyEnc, ...reset }).where(eq(s.checkinPoints.id, id)).returning({ id: s.checkinPoints.id }));
      if (!rows.length) throw new ApiError(404, "not_found", "Check-in point not found.");
      return c.json({ id }, 200);
    },
  )

  // ===================== F6: NFC =====================
  .openapi(
    createRoute({ method: "post", path: "/checkins/nfc/options", tags: ["Attendance"], summary: "After a tag tap: passkey options (60 s)",
      middleware: signedIn, request: body(Tap), responses: { 200: json(Options), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const f = features(c);
      const db = c.get("db");
      const now = c.get("now")();
      const { picc, cmac } = c.req.valid("json");
      takeAttempt("nfc-options", me.id, now, 30);
      const ctx: Partial<AdmitInput> & { method: "nfc"; at: Date } = { method: "nfc", at: now, userId: me.id };
      const result = await recordRefusal(db, ctx, async () => {
        const points = (await db.select().from(s.checkinPoints).where(eq(s.checkinPoints.status, "active"))).filter((p) => p.sunKeyEnc);
        if (!points.length) throw new ApiError(503, "not_configured", "No check-in point has a key.");
        let hit: { point: (typeof points)[number]; counter: number } | null = null;
        for (const p of points) {
          const sun = verifySun(open(f.encryptionKey, Buffer.from(p.sunKeyEnc as Uint8Array), p.id), picc, cmac);
          if (sun && sun.uid === p.tagUid.toUpperCase()) { hit = { point: p, counter: sun.counter }; break; }
        }
        if (!hit) throw new ApiError(422, "tag_invalid", "This tag is not one of ours.");
        ctx.checkinPointId = hit.point.id;
        const moved = await db.update(s.checkinPoints).set({ lastSunCounter: hit.counter }).where(and(
          eq(s.checkinPoints.id, hit.point.id), lt(s.checkinPoints.lastSunCounter, hit.counter), eq(s.checkinPoints.status, "active"),
        )).returning({ id: s.checkinPoints.id });
        if (!moved.length) throw new ApiError(409, "tag_replayed", "This tap was already used.");
        const d = await activeDevice(db, me.id);
        if (!d) throw new ApiError(422, "no_device", "This phone is not activated for attendance. Ask reception.");
        const options = await authOptions(f, d);
        const [ch] = await db.insert(s.attendanceChallenges).values({
          purpose: "checkin_nfc", userId: me.id, challenge: options.challenge, checkinPointId: hit.point.id, sessionId: sessionOf(me),
          expiresAt: new Date(now.getTime() + CHALLENGE_S * 1000),
        }).returning({ id: s.attendanceChallenges.id });
        return { challengeId: ch.id, options: options as unknown as Record<string, unknown> };
      });
      return c.json(result, 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/checkins/nfc", tags: ["Attendance"], summary: "Check in or out with the passkey answer",
      middleware: signedIn, request: body(NfcCheckin), responses: { 200: json(CheckinResult), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const f = features(c);
      const db = c.get("db");
      const now = c.get("now")();
      const { challengeId, clientEventId, response } = c.req.valid("json");
      if (await knownEvent(db, clientEventId)) throw new ApiError(409, "duplicate_event", "This event was already received.");
      const ctx: Partial<AdmitInput> & { method: "nfc"; at: Date } = { method: "nfc", at: now, userId: me.id };
      const result = await recordRefusal(db, ctx, async () => {
        const ch = await useChallenge(db, me, challengeId, "checkin_nfc", now);
        // Only a tag tap starts an NFC check-in, so its challenge always names the check-in point.
        if (!ch.checkinPointId) throw new ApiError(404, "not_found", "Challenge not found.");
        ctx.checkinPointId = ch.checkinPointId;
        const credId = typeof response.id === "string" ? response.id : "";
        const [d] = await db.select().from(s.attendanceDevices)
          .where(and(eq(s.attendanceDevices.passkeyCredentialId, credId), eq(s.attendanceDevices.userId, me.id)));
        if (!d) throw new ApiError(422, "passkey_invalid", "The passkey answer is not valid.");
        ctx.attendanceDeviceId = d.id;
        await checkPasskey(db, f, d, ch.challenge, response);
        if (d.revokedAt) {
          // The replaced phone still works for the owner: likely shared. Strike recorded, unconfirmed (no effect until the manager confirms).
          const eventId = await storeDenied(db, ctx, "device_revoked");
          await withActor(db, null, (tx) => recordStrike(tx, { userId: me.id, now, accessEventId: eventId, note: "revoked device used", createdBy: null }));
          throw new ApiError(403, "device_revoked", "This phone is no longer the attendance device.", { accessEventId: eventId });
        }
        return withActor(db, me.id, (tx) => admit(tx, {
          userId: me.id, at: now, method: "nfc", live: true, checkinPointId: ch.checkinPointId, attendanceDeviceId: d.id, clientEventId,
        }));
      });
      // The member never gets photo keys: their photos are for reception only.
      return c.json({ ...result, user: { ...result.user, photoKey: null } }, 200);
    },
  )

  // ===================== F7: member QR =====================
  .openapi(
    createRoute({ method: "post", path: "/me/pass/options", tags: ["Attendance"], summary: "Passkey options to unlock my QR pass",
      middleware: signedIn, responses: { 200: json(Options), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const f = features(c);
      const db = c.get("db");
      const now = c.get("now")();
      const d = await activeDevice(db, me.id);
      if (!d) throw new ApiError(422, "no_device", "This phone is not activated for attendance. Ask reception.");
      const options = await authOptions(f, d);
      const [ch] = await db.insert(s.attendanceChallenges).values({
        purpose: "pass_unlock", userId: me.id, challenge: options.challenge, sessionId: sessionOf(me), expiresAt: new Date(now.getTime() + CHALLENGE_S * 1000),
      }).returning({ id: s.attendanceChallenges.id });
      return c.json({ challengeId: ch.id, options: options as unknown as Record<string, unknown> }, 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/me/pass/unlock", tags: ["Attendance"], summary: "Unlock my QR pass for pass_unlock_min minutes",
      middleware: signedIn, request: body(ChallengeAnswer), responses: { 200: json(z.object({ unlockedUntil: z.string() })), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const f = features(c);
      const db = c.get("db");
      const now = c.get("now")();
      const { challengeId, response } = c.req.valid("json");
      const ch = await useChallenge(db, me, challengeId, "pass_unlock", now);
      const d = await activeDevice(db, me.id);
      if (!d || response.id !== d.passkeyCredentialId) throw new ApiError(422, "passkey_invalid", "The passkey answer is not valid.");
      await checkPasskey(db, f, d, ch.challenge, response);
      const [settings] = await db.select({ min: s.settings.passUnlockMin }).from(s.settings);
      const until = new Date(now.getTime() + (settings?.min ?? 5) * 60_000);
      await db.update(s.attendanceChallenges).set({ expiresAt: until }).where(eq(s.attendanceChallenges.id, ch.id));
      return c.json({ unlockedUntil: until.toISOString() }, 200);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/me/pass/qr", tags: ["Attendance"], summary: "My current 30-second QR (needs an unlock)",
      middleware: signedIn, responses: { 200: json(QrToken), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const f = features(c);
      const db = c.get("db");
      const now = c.get("now")();
      const d = await activeDevice(db, me.id);
      if (!d) throw new ApiError(422, "no_device", "This phone is not activated for attendance. Ask reception.");
      const [unlock] = await db.select({ sessionId: s.attendanceChallenges.sessionId }).from(s.attendanceChallenges).where(and(
        eq(s.attendanceChallenges.userId, me.id), eq(s.attendanceChallenges.purpose, "pass_unlock"),
        isNotNull(s.attendanceChallenges.usedAt), gt(s.attendanceChallenges.expiresAt, now),
        sql`${s.attendanceChallenges.usedAt} >= ${d.activatedAt}`,
      )).orderBy(desc(s.attendanceChallenges.expiresAt)).limit(1);
      if (!unlock || (unlock.sessionId && unlock.sessionId !== sessionOf(me))) throw new ApiError(409, "pass_locked", "Unlock the pass with your passkey.");
      const q = makeQr(open(f.encryptionKey, Buffer.from(d.qrSecretEnc as Uint8Array), d.id), d.id, qrStep(now));
      return c.json({ token: q.token, step: q.step, expiresAt: q.expiresAt.toISOString() }, 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/checkins/qr", tags: ["Attendance"], summary: "Reception scans a member's QR",
      middleware: staff, request: body(QrScan), responses: { 200: json(CheckinResult), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const f = features(c);
      const db = c.get("db");
      const now = c.get("now")();
      const { token, clientEventId } = c.req.valid("json");
      takeAttempt("qr-scan", me.id, now, 60);
      if (await knownEvent(db, clientEventId)) throw new ApiError(409, "duplicate_event", "This event was already received.");
      const ctx: Partial<AdmitInput> & { method: "qr"; at: Date } = { method: "qr", at: now };
      const result = await recordRefusal(db, ctx, async () => {
        const p = parseQr(token);
        const [d] = p ? await db.select().from(s.attendanceDevices).where(eq(s.attendanceDevices.id, p.id)) : [];
        if (!p || !d || !qrValid(open(f.encryptionKey, Buffer.from(d.qrSecretEnc as Uint8Array), d.id), p)) {
          throw new ApiError(422, "qr_invalid", "This QR code is not valid.");
        }
        Object.assign(ctx, { userId: d.userId, attendanceDeviceId: d.id });
        if (d.revokedAt) throw new ApiError(403, "device_revoked", "This phone is no longer the attendance device.");
        const cur = qrStep(now);
        if (p.step !== cur && p.step !== cur - 1) throw new ApiError(409, "qr_expired", "This QR code has expired.");
        const [used] = await db.select({ id: s.accessEvents.id }).from(s.accessEvents)
          .where(and(eq(s.accessEvents.attendanceDeviceId, d.id), eq(s.accessEvents.qrStep, p.step)));
        if (used) throw new ApiError(409, "qr_used", "This QR code was already used.");
        return withActor(db, me.id, (tx) => admit(tx, {
          userId: d.userId, at: now, method: "qr", live: true, attendanceDeviceId: d.id, qrStep: p.step, clientEventId,
        }));
      }, ["qr_invalid"]);
      return c.json(result, 200);
    },
  )

  // ===================== F10: offline sync and manual =====================
  .openapi(
    createRoute({ method: "post", path: "/checkins/sync", tags: ["Attendance"], summary: "Send check-ins recorded while offline (1 to 200)",
      middleware: staff, request: body(z.object({ events: z.array(SyncEvent).min(1).max(200) })),
      responses: { 200: json(z.object({ results: z.array(SyncItem) })), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const db = c.get("db");
      const now = c.get("now")();
      const [settings] = await db.select({ maxAge: s.settings.offlineMaxAgeMin }).from(s.settings);
      const events = [...c.req.valid("json").events].sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt));
      const results: z.infer<typeof SyncItem>[] = [];
      for (const e of events) {
        const at = new Date(e.occurredAt);
        const tooOld = settings?.maxAge ? at.getTime() < now.getTime() - settings.maxAge * 60_000 : localDate(at) !== localDate(now);
        if (at.getTime() > now.getTime() + 5 * 60_000 || tooOld) {
          results.push({ clientEventId: e.clientEventId, status: "rejected", reason: "bad_time" });
          continue;
        }
        results.push(await staffEvent(db, me.id, { ...e, at, method: "offline_sync", reason: e.reason ?? "offline", review: true }));
      }
      // Answer in the order the events were sent.
      const order = new Map(c.req.valid("json").events.map((e, i) => [e.clientEventId, i]));
      results.sort((a, b) => (order.get(a.clientEventId) ?? 0) - (order.get(b.clientEventId) ?? 0));
      return c.json({ results }, 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/reception/checkins", tags: ["Attendance"], summary: "Manual check-in or out by reception (audited)",
      middleware: staff, request: body(Manual), responses: { 200: json(SyncItem), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const db = c.get("db");
      const e = c.req.valid("json");
      const r = await staffEvent(db, me.id, { ...e, at: c.get("now")(), method: "manual", review: !!e.override, throwRefusal: true });
      return c.json(r, 200);
    },
  )

  // ===================== F8: visits =====================
  .openapi(
    createRoute({ method: "get", path: "/admin/visits", tags: ["Attendance"], summary: "Visits of a day; filter those needing review",
      middleware: manager, request: { query: VisitsQuery }, responses: { 200: json(z.array(Visit)), ...errors } }),
    async (c) => {
      const { date, needsReview } = c.req.valid("query");
      const rows = await c.get("db").select({ v: s.visits, name: s.user.name }).from(s.visits)
        .innerJoin(s.user, eq(s.user.id, s.visits.userId))
        .where(and(
          sql`("visits"."checkin_at" AT TIME ZONE 'Africa/Tripoli')::date = ${date}::date`,
          needsReview ? eq(s.visits.needsReview, needsReview === "true") : undefined,
        )).orderBy(asc(s.visits.checkinAt));
      return c.json(rows.map(({ v, name }) => ({
        visitId: v.id, user: { id: v.userId, name }, checkinAt: v.checkinAt.toISOString(), checkoutAt: iso(v.checkoutAt), checkoutType: v.checkoutType,
        bookingId: v.bookingId, subscriptionId: v.subscriptionId, needsReview: v.needsReview, reviewReason: v.reviewReason, reviewedAt: iso(v.reviewedAt),
      })), 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/admin/visits/{id}/review", tags: ["Attendance"], summary: "Mark a flagged visit as reviewed",
      middleware: manager, request: { params: IdParam, ...body(z.object({ note: z.string().trim().min(1).max(1000) })) },
      responses: { 200: json(z.object({ visitId: z.uuid(), reviewedAt: z.string() })), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const now = c.get("now")();
      const { id } = c.req.valid("param");
      const { note } = c.req.valid("json");
      await withActor(c.get("db"), me.id, async (tx) => {
        const [v] = await tx.select().from(s.visits).where(eq(s.visits.id, id)).for("update");
        if (!v) throw new ApiError(404, "not_found", "Visit not found.");
        if (!v.needsReview || v.reviewedAt) throw new ApiError(409, "wrong_state", "This visit is not waiting for review.");
        await tx.update(s.visits).set({ reviewedBy: me.id, reviewedAt: now, reviewNote: note }).where(eq(s.visits.id, id));
      });
      return c.json({ visitId: id, reviewedAt: now.toISOString() }, 200);
    },
  );

/** Looks up an activation by its token and checks it is for this user, unused and in time. */
async function activation(db: Db, me: SessionUser, token: string, now: Date) {
  const [a] = await db.select().from(s.attendanceChallenges)
    .where(and(eq(s.attendanceChallenges.tokenHash, sha256(token)), eq(s.attendanceChallenges.purpose, "activation")));
  if (!a) throw new ApiError(404, "not_found", "Activation not found.");
  if (a.userId !== me.id) throw new ApiError(403, "forbidden", "This activation is for another account.");
  if (a.usedAt) throw new ApiError(409, "activation_used", "This activation was already used.");
  if (a.expiresAt <= now) throw new ApiError(409, "activation_expired", "This activation has expired. Ask reception for a new one.");
  if (a.sessionId && a.sessionId !== sessionOf(me)) throw new ApiError(403, "forbidden", "Finish the activation on the phone that started it.");
  return a;
}

/** One staff-entered event (offline sync or manual): idempotent by clientEventId; returns one result item. */
async function staffEvent(db: Db, staffId: string, e: {
  clientEventId: string; userId: string; direction: "in" | "out"; at: Date; method: "offline_sync" | "manual"; reason: string; review: boolean; throwRefusal?: boolean;
}): Promise<z.infer<typeof SyncItem>> {
  const known = await knownEvent(db, e.clientEventId);
  if (known) return { clientEventId: e.clientEventId, status: "duplicate", ...known };
  const [u] = await db.select({ id: s.user.id }).from(s.user).where(eq(s.user.id, e.userId));
  if (!u) {
    if (e.throwRefusal) throw new ApiError(404, "not_found", "User not found.");
    return { clientEventId: e.clientEventId, status: "rejected", reason: "unknown_user" };
  }
  const input: AdmitInput = {
    userId: e.userId, at: e.at, method: e.method, live: false, direction: e.direction, review: e.review,
    staffId, manualReason: e.reason, clientEventId: e.clientEventId,
  };
  const run = () => withActor(db, staffId, async (tx) => {
    const r = await admit(tx, input);
    if (e.method === "manual") {
      await tx.insert(s.auditLog).values({
        actorId: staffId, entity: "access_events", entityId: r.accessEventId, action: "manual_checkin",
        after: { userId: e.userId, direction: e.direction, reason: e.reason, override: e.review },
      });
    }
    return r;
  });
  try {
    const r = e.throwRefusal ? await recordRefusal(db, input, run) : await run();
    return {
      clientEventId: e.clientEventId, status: r.needsReview ? "needs_review" : "accepted", accessEventId: r.accessEventId, visitId: r.visitId,
      ...(r.needsReview ? { reason: r.needsReview } : {}),
    };
  } catch (err) {
    if (e.throwRefusal) throw err;
    if (pgError(err)?.code === "23505") {
      const again = await knownEvent(db, e.clientEventId);
      if (again) return { clientEventId: e.clientEventId, status: "duplicate", ...again };
    }
    if (err instanceof ApiError) return { clientEventId: e.clientEventId, status: "rejected", reason: err.code };
    throw err;
  }
}
