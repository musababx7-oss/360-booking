// Room guests: invites (link shown once), accept, attendee list, at-door add, the guest's 30-second QR and its scan.
import { createRoute, z } from "@hono/zod-openapi";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import * as s from "@db/schema";
import { admit, knownEvent, recordRefusal, type AdmitInput } from "../lib/attendance";
import { newToken, sha256 } from "../lib/crypto";
import { ApiError, pgError } from "../lib/errors";
import { features } from "../lib/features";
import { makeQr, parseQr, qrStep, qrValid } from "../lib/qr";
import { body, errors, json, router } from "../lib/router";
import { withActor } from "../lib/tx";
import { requireRole } from "../middleware/auth";
import type { SessionUser, Tx } from "../types";
import { IdParam } from "../validation/common";

const staff = [requireRole("reception")];
const LIVE = ["confirmed", "checked_in"] as const;
const TokenParam = z.object({ token: z.string().min(10).max(200).openapi({ param: { name: "token", in: "path" } }) });
const AttendeeParams = z.object({
  id: z.uuid().openapi({ param: { name: "id", in: "path" } }),
  attendeeId: z.uuid().openapi({ param: { name: "attendeeId", in: "path" } }),
});
const AttendeeIdParam = z.object({ attendeeId: z.uuid().openapi({ param: { name: "attendeeId", in: "path" } }) });
const Attendee = z.object({
  attendeeId: z.uuid(), method: z.string(), user: z.object({ id: z.string(), name: z.string() }).nullable(),
  acceptedAt: z.string().nullable(), revokedAt: z.string().nullable(),
}).openapi("Attendee");
const QrToken = z.object({ token: z.string(), step: z.number(), expiresAt: z.string() });

const isStaff = (me: SessionUser) => me.role === "reception";
const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** The booking, locked; 404 unless the caller owns it (or is staff, when allowed). */
async function lockBooking(tx: Tx, id: string, me: SessionUser, staffMay: boolean) {
  const [b] = await tx.select().from(s.bookings).where(eq(s.bookings.id, id)).for("update");
  if (!b || (b.userId !== me.id && !(staffMay && isStaff(me)))) throw new ApiError(404, "not_found", "Booking not found.");
  return b;
}
const liveCount = async (tx: Tx, bookingId: string) => (await tx.select({ n: sql<number>`count(*)::int` }).from(s.bookingAttendees)
  .where(and(eq(s.bookingAttendees.bookingId, bookingId), isNull(s.bookingAttendees.revokedAt))))[0].n;

/** The invite and its booking; 404 for an unknown token, 409 invite_expired once the booking is over or gone. */
async function invite(tx: Tx, token: string, now: Date) {
  const [row] = await tx.select({ a: s.bookingAttendees, b: s.bookings, room: s.spaces.name, organiser: s.user.name })
    .from(s.bookingAttendees)
    .innerJoin(s.bookings, eq(s.bookings.id, s.bookingAttendees.bookingId))
    .innerJoin(s.spaces, eq(s.spaces.id, s.bookings.spaceId))
    .innerJoin(s.user, eq(s.user.id, s.bookings.userId))
    .where(eq(s.bookingAttendees.inviteTokenHash, sha256(token)));
  if (!row || row.a.revokedAt) throw new ApiError(404, "not_found", "Invite not found.");
  const live = (["pending_payment", ...LIVE] as string[]).includes(row.b.status);
  if (!row.a.userId && (!live || row.b.endsAt <= now)) throw new ApiError(409, "invite_expired", "This invite has expired.");
  return row;
}

export const guestRoutes = router()
  .openapi(
    createRoute({ method: "post", path: "/bookings/{id}/invites", tags: ["Guests"], summary: "Create invite links for my room booking",
      middleware: [requireRole()], request: { params: IdParam, ...body(z.object({ count: z.int().min(1).max(50) })) },
      responses: { 201: json(z.object({ invites: z.array(z.object({ attendeeId: z.uuid(), token: z.string() })) })), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const now = c.get("now")();
      const { id } = c.req.valid("param");
      const { count } = c.req.valid("json");
      const invites = await withActor(c.get("db"), me.id, async (tx) => {
        const b = await lockBooking(tx, id, me, false);
        if (b.kind !== "room") throw new ApiError(422, "not_room", "Only room bookings have guests.");
        if (!(["pending_payment", ...LIVE] as string[]).includes(b.status) || b.endsAt <= now) throw new ApiError(409, "wrong_state", "This booking is over or cancelled.");
        if ((await liveCount(tx, id)) + count > (b.attendees ?? 1) - 1) throw new ApiError(422, "too_many_attendees", "More guests than the booking allows.");
        const out: { attendeeId: string; token: string }[] = [];
        for (let i = 0; i < count; i++) {
          const token = newToken();
          const [a] = await tx.insert(s.bookingAttendees).values({ bookingId: id, inviteTokenHash: sha256(token), method: "pre_registered" })
            .returning({ id: s.bookingAttendees.id });
          out.push({ attendeeId: a.id, token });
        }
        return out;
      });
      return c.json({ invites }, 201);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/bookings/{id}/attendees", tags: ["Guests"], summary: "Guests of a room booking",
      middleware: [requireRole()], request: { params: IdParam }, responses: { 200: json(z.array(Attendee)), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const { id } = c.req.valid("param");
      const db = c.get("db");
      const [b] = await db.select({ userId: s.bookings.userId }).from(s.bookings).where(eq(s.bookings.id, id));
      if (!b || (b.userId !== me.id && !isStaff(me))) throw new ApiError(404, "not_found", "Booking not found.");
      const rows = await db.select({ a: s.bookingAttendees, name: s.user.name }).from(s.bookingAttendees)
        .leftJoin(s.user, eq(s.user.id, s.bookingAttendees.userId))
        .where(eq(s.bookingAttendees.bookingId, id)).orderBy(asc(s.bookingAttendees.createdAt));
      return c.json(rows.map(({ a, name }) => ({
        attendeeId: a.id, method: a.method, user: a.userId ? { id: a.userId, name: name ?? "" } : null, acceptedAt: iso(a.acceptedAt), revokedAt: iso(a.revokedAt),
      })), 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/bookings/{id}/attendees/{attendeeId}/revoke", tags: ["Guests"], summary: "Remove a guest (frees the place)",
      middleware: [requireRole()], request: { params: AttendeeParams }, responses: { 200: json(z.object({ revokedAt: z.string() })), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const now = c.get("now")();
      const { id, attendeeId } = c.req.valid("param");
      await withActor(c.get("db"), me.id, async (tx) => {
        await lockBooking(tx, id, me, true);
        const [a] = await tx.select().from(s.bookingAttendees).where(and(eq(s.bookingAttendees.id, attendeeId), eq(s.bookingAttendees.bookingId, id)));
        if (!a) throw new ApiError(404, "not_found", "Guest not found.");
        if (a.revokedAt) throw new ApiError(409, "wrong_state", "This guest was already removed.");
        await tx.update(s.bookingAttendees).set({ revokedAt: now }).where(eq(s.bookingAttendees.id, attendeeId));
      });
      return c.json({ revokedAt: now.toISOString() }, 200);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/invites/{token}", tags: ["Guests"], summary: "Invite page (public)",
      request: { params: TokenParam },
      responses: { 200: json(z.object({ roomName: z.string(), startsAt: z.string(), endsAt: z.string(), organiserName: z.string() })), ...errors } }),
    async (c) => {
      const db = c.get("db");
      const r = await db.transaction((tx) => invite(tx as Tx, c.req.valid("param").token, c.get("now")()));
      return c.json({ roomName: r.room, startsAt: r.b.startsAt.toISOString(), endsAt: r.b.endsAt.toISOString(), organiserName: r.organiser }, 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/invites/{token}/accept", tags: ["Guests"], summary: "Accept an invite (verified email and phone)",
      middleware: [requireRole()], request: { params: TokenParam },
      responses: { 200: json(z.object({ attendeeId: z.uuid(), bookingId: z.uuid() })), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const now = c.get("now")();
      const { token } = c.req.valid("param");
      if (me.role === "manager") throw new ApiError(403, "forbidden", "The manager account cannot book or use the reception desk.");
      const result = await withActor(c.get("db"), me.id, async (tx) => {
        const [u] = await tx.select().from(s.user).where(eq(s.user.id, me.id));
        if (!u.emailVerified || !u.phoneNumberVerified) throw new ApiError(403, "not_verified", "Confirm the email and the phone number first.");
        const r = await invite(tx, token, now);
        await tx.select({ id: s.bookings.id }).from(s.bookings).where(eq(s.bookings.id, r.b.id)).for("update"); // R11
        const [a] = await tx.select().from(s.bookingAttendees).where(eq(s.bookingAttendees.id, r.a.id)).for("update");
        if (a.userId) throw new ApiError(409, "invite_used", "This invite was already used.");
        if (r.b.userId === me.id) throw new ApiError(409, "own_booking", "This is your own booking.");
        try {
          await tx.transaction((sp) => sp.update(s.bookingAttendees).set({ userId: me.id, acceptedAt: now }).where(eq(s.bookingAttendees.id, a.id)));
        } catch (err) {
          if (pgError(err)?.code === "23505") throw new ApiError(409, "duplicate", "You are already a guest of this booking.");
          throw err;
        }
        return { attendeeId: a.id, bookingId: r.b.id };
      });
      return c.json(result, 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/reception/bookings/{id}/attendees", tags: ["Guests"], summary: "Add a guest at the door",
      middleware: staff, request: { params: IdParam, ...body(z.object({ userId: z.string().min(1).max(64) })) },
      responses: { 201: json(z.object({ attendeeId: z.uuid() })), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const now = c.get("now")();
      const { id } = c.req.valid("param");
      const { userId } = c.req.valid("json");
      const attendeeId = await withActor(c.get("db"), me.id, async (tx) => {
        const b = await lockBooking(tx, id, me, true);
        if (b.kind !== "room") throw new ApiError(422, "not_room", "Only room bookings have guests.");
        const [u] = await tx.select({ id: s.user.id }).from(s.user).where(eq(s.user.id, userId));
        if (!u) throw new ApiError(404, "not_found", "User not found.");
        const [dup] = await tx.select({ id: s.bookingAttendees.id }).from(s.bookingAttendees)
          .where(and(eq(s.bookingAttendees.bookingId, id), eq(s.bookingAttendees.userId, userId)));
        if (dup || userId === b.userId) throw new ApiError(409, "duplicate", "This person is already on the booking.");
        if ((await liveCount(tx, id)) + 1 > (b.attendees ?? 1) - 1) throw new ApiError(422, "too_many_attendees", "More guests than the booking allows.");
        const [a] = await tx.insert(s.bookingAttendees).values({ bookingId: id, userId, method: "at_door", acceptedAt: now })
          .returning({ id: s.bookingAttendees.id });
        return a.id;
      });
      return c.json({ attendeeId }, 201);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/me/guest-passes/{attendeeId}/qr", tags: ["Guests"], summary: "My guest pass QR (only during the booking)",
      middleware: [requireRole()], request: { params: AttendeeIdParam }, responses: { 200: json(QrToken), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const f = features(c);
      const now = c.get("now")();
      const db = c.get("db");
      const { attendeeId } = c.req.valid("param");
      const [row] = await db.select({ a: s.bookingAttendees, b: s.bookings }).from(s.bookingAttendees)
        .innerJoin(s.bookings, eq(s.bookings.id, s.bookingAttendees.bookingId))
        .where(and(eq(s.bookingAttendees.id, attendeeId), eq(s.bookingAttendees.userId, me.id), isNull(s.bookingAttendees.revokedAt)));
      if (!row) throw new ApiError(404, "not_found", "Guest pass not found.");
      const [settings] = await db.select({ early: s.settings.checkinEarlyMin }).from(s.settings);
      const from = new Date(row.b.startsAt.getTime() - (settings?.early ?? 0) * 60_000);
      if (!(LIVE as readonly string[]).includes(row.b.status) || now < from || now >= row.b.endsAt) {
        throw new ApiError(409, "pass_not_valid_now", "The guest pass works only during the booking.");
      }
      const q = makeQr(f.guestPassKey, attendeeId, qrStep(now));
      return c.json({ token: q.token, step: q.step, expiresAt: q.expiresAt.toISOString() }, 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/checkins/guest", tags: ["Guests"], summary: "Reception scans a guest pass",
      middleware: staff, request: body(z.object({ token: z.string().min(1).max(200), clientEventId: z.uuid() })),
      responses: { 200: json(z.record(z.string(), z.unknown())), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const f = features(c);
      const db = c.get("db");
      const now = c.get("now")();
      const { token, clientEventId } = c.req.valid("json");
      if (await knownEvent(db, clientEventId)) throw new ApiError(409, "duplicate_event", "This event was already received.");
      const ctx: Partial<AdmitInput> & { method: "guest_pass"; at: Date } = { method: "guest_pass", at: now };
      const result = await recordRefusal(db, ctx, async () => {
        const p = parseQr(token);
        const [a] = p && qrValid(f.guestPassKey, p)
          ? await db.select().from(s.bookingAttendees).where(eq(s.bookingAttendees.id, p.id)) : [];
        if (!p || !a?.userId) throw new ApiError(422, "qr_invalid", "This QR code is not valid.");
        Object.assign(ctx, { userId: a.userId, bookingAttendeeId: a.id });
        const cur = qrStep(now);
        if (p.step !== cur && p.step !== cur - 1) throw new ApiError(409, "qr_expired", "This QR code has expired.");
        const [used] = await db.select({ id: s.accessEvents.id }).from(s.accessEvents)
          .where(and(eq(s.accessEvents.bookingAttendeeId, a.id), eq(s.accessEvents.qrStep, p.step)));
        if (used) throw new ApiError(409, "qr_used", "This QR code was already used.");
        return withActor(db, me.id, (tx) => admit(tx, {
          userId: a.userId!, at: now, method: "guest_pass", live: true, bookingAttendeeId: a.id, qrStep: p.step, clientEventId,
        }));
      });
      return c.json(result, 200);
    },
  );
