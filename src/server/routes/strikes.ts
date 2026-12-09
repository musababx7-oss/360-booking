// Account-sharing strikes: reported by reception or the manager (or found automatically), only a confirmed one has an effect.
import { createRoute, z } from "@hono/zod-openapi";
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import * as s from "@db/schema";
import { latestPhotoKey } from "../lib/photos";
import { cancelBooking } from "../lib/cancel";
import { ApiError, pgError } from "../lib/errors";
import { body, errors, json, router } from "../lib/router";
import { expireExtensions } from "../lib/rules";
import { countingStrikes, levelFor, recordStrike } from "../lib/strikes";
import { withActor } from "../lib/tx";
import { requireRole } from "../middleware/auth";
import type { Tx } from "../types";
import { IdParam } from "../validation/common";
import { UserIdParam } from "../validation/payments";

const Note = z.object({ note: z.string().trim().min(1).max(1000) });
const Strike = z.object({
  id: z.uuid(), userId: z.string(), level: z.enum(["warning", "suspension", "termination"]), accessEventId: z.uuid().nullable(),
  note: z.string().nullable(), createdBy: z.string().nullable(), createdAt: z.string(), confirmedBy: z.string().nullable(),
  confirmedAt: z.string().nullable(), dismissedBy: z.string().nullable(), dismissedAt: z.string().nullable(),
}).openapi("Strike");
const StrikeListItem = Strike.extend({
  user: z.object({ id: z.string(), name: z.string(), photoKey: z.string().nullable() }),
  accessEventAt: z.string().nullable(),
}).openapi("StrikeListItem");
const Confirmed = z.object({
  strike: Strike, effect: z.enum(["warning", "suspension", "termination"]), suspendedUntil: z.string().optional(),
  cancelledBookings: z.array(z.uuid()), cancelledSubscriptions: z.array(z.uuid()),
}).openapi("StrikeConfirmed");
const ListQuery = z.object({
  status: z.enum(["pending", "confirmed", "dismissed"]).optional().openapi({ param: { name: "status", in: "query" } }),
  userId: z.string().max(64).optional().openapi({ param: { name: "userId", in: "query" } }),
});

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const view = (x: typeof s.sharingStrikes.$inferSelect) => ({
  id: x.id, userId: x.userId, level: x.level, accessEventId: x.accessEventId, note: x.note, createdBy: x.createdBy,
  createdAt: x.createdAt.toISOString(), confirmedBy: x.confirmedBy, confirmedAt: iso(x.confirmedAt), dismissedBy: x.dismissedBy, dismissedAt: iso(x.dismissedAt),
});
const duplicate = (err: unknown) => {
  if (pgError(err)?.code === "23505") throw new ApiError(409, "duplicate", "This access event was already reported.");
  throw err;
};

async function pendingStrike(tx: Tx, id: string) {
  const [st] = await tx.select().from(s.sharingStrikes).where(eq(s.sharingStrikes.id, id)).for("update");
  if (!st) throw new ApiError(404, "not_found", "Strike not found.");
  if (st.confirmedAt || st.dismissedAt) throw new ApiError(409, "wrong_state", "This strike was already decided.");
  return st;
}

/** Level 2: suspend, cancel the bookings inside the window (refund tier as credit, Q19), close the open visit. */
async function suspend(tx: Tx, userId: string, managerId: string, now: Date) {
  const [settings] = await tx.select({ days: s.settings.suspensionDays }).from(s.settings);
  const until = new Date(now.getTime() + (settings?.days ?? 7) * 86_400_000);
  await tx.update(s.user).set({ status: "suspended", suspendedUntil: until }).where(eq(s.user.id, userId));
  const hit = await tx.select().from(s.bookings).where(and(
    eq(s.bookings.userId, userId), inArray(s.bookings.status, ["pending_payment", "confirmed"]), lt(s.bookings.startsAt, until), gt(s.bookings.endsAt, now),
  )).for("update");
  for (const b of hit) await cancelBooking(tx, b, { now, reason: "suspended: account sharing", changedBy: managerId, actorId: managerId });
  await tx.update(s.visits).set({ checkoutAt: now, checkoutType: "staff" }).where(and(eq(s.visits.userId, userId), isNull(s.visits.checkoutAt)));
  return { until, cancelledBookings: hit.map((b) => b.id) };
}

/** Level 3+: plans end with no refund and no credit, their bookings are cancelled, the phone is revoked. The account stays active. */
async function terminate(tx: Tx, userId: string, managerId: string, now: Date) {
  const subs = await tx.update(s.subscriptions).set({ status: "cancelled" }).where(and(
    eq(s.subscriptions.userId, userId), inArray(s.subscriptions.status, ["pending_payment", "active", "frozen"]),
  )).returning({ id: s.subscriptions.id });
  const ids = subs.map((x) => x.id);
  if (ids.length) {
    const hit = await tx.select({ id: s.bookings.id }).from(s.bookings).where(and(
      inArray(s.bookings.subscriptionId, ids), inArray(s.bookings.status, ["pending_payment", "confirmed"]), gt(s.bookings.endsAt, now),
    ));
    for (const b of hit) {
      await expireExtensions(tx, now, b.id);
      await tx.update(s.bookings).set({ status: "cancelled", cancelReason: "subscription terminated: account sharing", changedBy: managerId })
        .where(eq(s.bookings.id, b.id));
    }
  }
  await tx.update(s.attendanceDevices).set({ revokedAt: now, revokedReason: "sharing termination" })
    .where(and(eq(s.attendanceDevices.userId, userId), isNull(s.attendanceDevices.revokedAt)));
  return { cancelledSubscriptions: ids };
}

export const strikeRoutes = router()
  .openapi(
    createRoute({ method: "post", path: "/reception/access-events/{id}/report-sharing", tags: ["Strikes"], summary: "Report account sharing on a check-in",
      middleware: [requireRole("reception")], request: { params: IdParam, ...body(Note) }, responses: { 201: json(Strike), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const { id } = c.req.valid("param");
      const { note } = c.req.valid("json");
      const st = await withActor(c.get("db"), me.id, async (tx) => {
        const [ev] = await tx.select({ userId: s.accessEvents.userId }).from(s.accessEvents).where(eq(s.accessEvents.id, id));
        if (!ev?.userId) throw new ApiError(404, "not_found", "Access event not found.");
        return recordStrike(tx, { userId: ev.userId, now: c.get("now")(), accessEventId: id, note, createdBy: me.id });
      }).catch(duplicate);
      return c.json(view(st), 201);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/admin/users/{id}/strikes", tags: ["Strikes"], summary: "Record a strike for a member",
      middleware: [requireRole("manager")], request: { params: UserIdParam, ...body(Note.extend({ accessEventId: z.uuid().optional() })) },
      responses: { 201: json(Strike), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const { id } = c.req.valid("param");
      const { note, accessEventId } = c.req.valid("json");
      const st = await withActor(c.get("db"), me.id, async (tx) => {
        const [u] = await tx.select({ id: s.user.id }).from(s.user).where(eq(s.user.id, id));
        if (!u) throw new ApiError(404, "not_found", "User not found.");
        return recordStrike(tx, { userId: id, now: c.get("now")(), accessEventId, note, createdBy: me.id });
      }).catch(duplicate);
      return c.json(view(st), 201);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/admin/strikes", tags: ["Strikes"], summary: "Strikes, by status and member",
      middleware: [requireRole("manager")], request: { query: ListQuery }, responses: { 200: json(z.array(StrikeListItem)), ...errors } }),
    async (c) => {
      const { status, userId } = c.req.valid("query");
      const t = s.sharingStrikes;
      const rows = await c.get("db").select({ st: t, name: s.user.name, photoKey: latestPhotoKey(), at: s.accessEvents.occurredAt }).from(t)
        .innerJoin(s.user, eq(s.user.id, t.userId))
        .leftJoin(s.accessEvents, eq(s.accessEvents.id, t.accessEventId))
        .where(and(
        userId ? eq(t.userId, userId) : undefined,
        status === "pending" ? and(isNull(t.confirmedAt), isNull(t.dismissedAt)) : undefined,
        status === "confirmed" ? isNotNull(t.confirmedAt) : undefined,
        status === "dismissed" ? isNotNull(t.dismissedAt) : undefined,
      )).orderBy(desc(t.createdAt));
      return c.json(rows.map((r) => ({
        ...view(r.st), user: { id: r.st.userId, name: r.name, photoKey: r.photoKey }, accessEventAt: iso(r.at),
      })), 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/admin/strikes/{id}/confirm", tags: ["Strikes"], summary: "Confirm a strike and apply its effect",
      middleware: [requireRole("manager")], request: { params: IdParam }, responses: { 200: json(Confirmed), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const now = c.get("now")();
      const { id } = c.req.valid("param");
      const result = await withActor(c.get("db"), me.id, async (tx) => {
        const st = await pendingStrike(tx, id);
        await tx.select({ id: s.user.id }).from(s.user).where(eq(s.user.id, st.userId)).for("update"); // R9
        const level = levelFor((await countingStrikes(tx, st.userId, now, st.id)) + 1);
        const [saved] = await tx.update(s.sharingStrikes).set({ level, confirmedBy: me.id, confirmedAt: now }).where(eq(s.sharingStrikes.id, id)).returning();
        const out = { strike: view(saved), effect: level, cancelledBookings: [] as string[], cancelledSubscriptions: [] as string[] };
        if (level === "suspension") {
          const r = await suspend(tx, st.userId, me.id, now);
          return { ...out, suspendedUntil: r.until.toISOString(), cancelledBookings: r.cancelledBookings };
        }
        if (level === "termination") return { ...out, ...(await terminate(tx, st.userId, me.id, now)) };
        return out;
      });
      return c.json(result, 200);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/admin/strikes/{id}/dismiss", tags: ["Strikes"], summary: "Dismiss a strike (no effect)",
      middleware: [requireRole("manager")], request: { params: IdParam, ...body(Note) }, responses: { 200: json(Strike), ...errors } }),
    async (c) => {
      const me = c.get("user")!;
      const { id } = c.req.valid("param");
      const { note } = c.req.valid("json");
      const st = await withActor(c.get("db"), me.id, async (tx) => {
        const cur = await pendingStrike(tx, id);
        const [saved] = await tx.update(s.sharingStrikes)
          .set({ dismissedBy: me.id, dismissedAt: c.get("now")(), note: cur.note ? `${cur.note}\n— dismissed: ${note}` : `dismissed: ${note}` })
          .where(eq(s.sharingStrikes.id, id)).returning();
        return saved;
      });
      return c.json(view(st), 200);
    },
  );
