// Who may come in, and the visit record: one admission rule for NFC, QR, guest pass, manual and offline check-ins.
import { and, desc, eq, gt, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import * as s from "@db/schema";
import { photoKeys } from "./photos";
import { closeStaleVisits } from "../worker/jobs";
import { ApiError, pgError } from "./errors";
import { isSuspended, localDate, openingWindow } from "./rules";
import { bookSeatForDay } from "./seats";
import { withActor } from "./tx";
import type { Db, Tx } from "../types";

type Method = "nfc" | "qr" | "guest_pass" | "manual" | "offline_sync";

export type AdmitInput = {
  userId: string;
  at: Date;
  method: Method;
  /** A live tap or scan (NFC, QR, guest pass): a too-quick second scan is not a check-out. */
  live: boolean;
  /** Manual and offline events say which way the person went; live taps toggle. */
  direction?: "in" | "out";
  /** Offline sync and a staff override: a refused admission still opens the visit, flagged for the manager. */
  review?: boolean;
  staffId?: string | null;
  manualReason?: string | null;
  checkinPointId?: string | null;
  attendanceDeviceId?: string | null;
  bookingAttendeeId?: string | null;
  qrStep?: number | null;
  clientEventId?: string | null;
};

export type CheckinResult = {
  result: "granted";
  direction: "in" | "out";
  accessEventId: string;
  visitId: string | null;
  bookingId: string | null;
  subscriptionId: string | null;
  autoBookedSeat: boolean;
  /** Set when the visit was flagged for the manager instead of refused (offline sync, override). */
  needsReview?: string;
  user: { id: string; name: string; photoKey: string | null; passkeySynced: boolean | null };
};

type Entitlement = { bookingId: string | null; subscriptionId: string | null; autoBookedSeat: boolean };

/** What lets this person in at `at`, in the contract's order: own booking, desk plan, guest invite, then an auto-booked seat (Q3). */
async function entitlement(tx: Tx, user: typeof s.user.$inferSelect, at: Date, attendeeId: string | null): Promise<Entitlement> {
  const [settings] = await tx.select({ early: s.settings.checkinEarlyMin }).from(s.settings);
  const roomOpenFrom = sql`${s.bookings.startsAt} - make_interval(mins => ${settings?.early ?? 0})`;

  if (attendeeId) {
    // A guest pass admits only to the booking it belongs to (R11: the booking must still be live).
    const [g] = await tx.select({ bookingId: s.bookings.id }).from(s.bookingAttendees)
      .innerJoin(s.bookings, eq(s.bookings.id, s.bookingAttendees.bookingId))
      .where(and(
        eq(s.bookingAttendees.id, attendeeId), isNotNull(s.bookingAttendees.acceptedAt), isNull(s.bookingAttendees.revokedAt),
        inArray(s.bookings.status, ["confirmed", "checked_in"]), lte(roomOpenFrom, at), gt(s.bookings.endsAt, at),
      ));
    if (!g) throw new ApiError(422, "no_booking", "This guest pass is not valid now.");
    return { bookingId: g.bookingId, subscriptionId: null, autoBookedSeat: false };
  }

  // (a) the person's own booking covering `at` (rooms may be entered checkin_early_min before the start)
  const [own] = await tx.select({ id: s.bookings.id, subscriptionId: s.bookings.subscriptionId }).from(s.bookings).where(and(
    eq(s.bookings.userId, user.id), inArray(s.bookings.status, ["confirmed", "checked_in"]), gt(s.bookings.endsAt, at),
    or(
      and(eq(s.bookings.kind, "seat"), lte(s.bookings.startsAt, at)),
      and(eq(s.bookings.kind, "room"), lte(roomOpenFrom, at)),
    ),
  )).orderBy(s.bookings.startsAt).limit(1);
  if (own) return { bookingId: own.id, subscriptionId: own.subscriptionId, autoBookedSeat: false };

  let win: { opensAt: Date; closesAt: Date } | null = null;
  try { win = await openingWindow(tx, localDate(at)); } catch (err) { if (!(err instanceof ApiError)) throw err; }
  const insideHours = !!win && win.opensAt <= at && at < win.closesAt;

  // (b) an active plan with a fixed desk, during opening hours (R8)
  if (insideHours) {
    const [desk] = await tx.select({ id: s.subscriptions.id }).from(s.subscriptions).where(and(
      eq(s.subscriptions.userId, user.id), eq(s.subscriptions.status, "active"), isNotNull(s.subscriptions.deskSpaceId),
      lte(s.subscriptions.startsAt, at), gt(s.subscriptions.endsAt, at),
    )).limit(1);
    if (desk) return { bookingId: null, subscriptionId: desk.id, autoBookedSeat: false };
  }

  // (c) an accepted invite to a room booking covering `at`
  const [guest] = await tx.select({ bookingId: s.bookings.id }).from(s.bookingAttendees)
    .innerJoin(s.bookings, eq(s.bookings.id, s.bookingAttendees.bookingId))
    .where(and(
      eq(s.bookingAttendees.userId, user.id), isNotNull(s.bookingAttendees.acceptedAt), isNull(s.bookingAttendees.revokedAt),
      inArray(s.bookings.status, ["confirmed", "checked_in"]), lte(roomOpenFrom, at), gt(s.bookings.endsAt, at),
    )).limit(1);
  if (guest) return { bookingId: guest.bookingId, subscriptionId: null, autoBookedSeat: false };

  // (d) Q3: a usable plan covering today → book a free seat now
  const subs = await tx.select({ id: s.subscriptions.id, status: s.subscriptions.status, startsAt: s.subscriptions.startsAt, endsAt: s.subscriptions.endsAt })
    .from(s.subscriptions)
    .where(and(eq(s.subscriptions.userId, user.id), inArray(s.subscriptions.status, ["active", "pending_payment"]), lte(s.subscriptions.startsAt, at), gt(s.subscriptions.endsAt, at)));
  const usable = win ? subs.find((x) => x.status === "active" && x.startsAt <= win.opensAt && x.endsAt >= win.closesAt) : undefined;
  if (!usable) {
    if (subs.some((x) => x.status === "pending_payment")) throw new ApiError(422, "subscription_unpaid", "Pay for the subscription first.");
    throw new ApiError(422, "no_booking", "No booking or plan covers this time.");
  }
  if (!user.emailVerified || !user.phoneNumberVerified) throw new ApiError(403, "not_verified", "Confirm the email and the phone number first.");
  if (!insideHours) throw new ApiError(422, "no_booking", "The space is closed now.");
  try {
    const seat = await bookSeatForDay(tx, { userId: user.id, subscriptionId: usable.id, date: localDate(at), now: at, source: "walk_in" });
    return { bookingId: seat.id, subscriptionId: usable.id, autoBookedSeat: true };
  } catch (err) {
    if (err instanceof ApiError && err.code === "full") throw new ApiError(409, "no_free_seat", "Every seat is taken today.");
    throw err;
  }
}

async function insertEvent(tx: Tx, i: AdmitInput, direction: "in" | "out") {
  const [ev] = await tx.insert(s.accessEvents).values({
    clientEventId: i.clientEventId ?? null, checkinPointId: i.checkinPointId ?? null, attendanceDeviceId: i.attendanceDeviceId ?? null,
    bookingAttendeeId: i.bookingAttendeeId ?? null, method: i.method, qrStep: i.qrStep ?? null, userId: i.userId, direction,
    result: "granted", staffId: i.staffId ?? null, manualReason: i.staffId ? (i.manualReason ?? "manual") : null, occurredAt: i.at,
  }).returning({ id: s.accessEvents.id });
  return ev.id;
}

const flag = (tx: Tx, visitId: string, reason: string) =>
  tx.update(s.visits).set({ needsReview: true, reviewReason: reason }).where(eq(s.visits.id, visitId));

/** Applies one check-in or check-out inside the caller's transaction. Throws ApiError when admission is refused. */
export async function admit(tx: Tx, i: AdmitInput): Promise<CheckinResult> {
  const [user] = await tx.select().from(s.user).where(eq(s.user.id, i.userId)).for("update");
  if (!user) throw new ApiError(404, "not_found", "User not found.");
  let passkeySynced: boolean | null = null;
  if (i.attendanceDeviceId) {
    const [d] = await tx.select({ synced: s.attendanceDevices.credentialBackedUp }).from(s.attendanceDevices).where(eq(s.attendanceDevices.id, i.attendanceDeviceId));
    passkeySynced = d?.synced ?? null;
  }
  const who = { id: user.id, name: user.name, photoKey: (await photoKeys(tx, user.id))[0] ?? null, passkeySynced };
  const base = { result: "granted" as const, user: who, autoBookedSeat: false };

  await closeStaleVisits(tx, user.id, i.at); // R8 step 0
  const [open] = await tx.select().from(s.visits).where(and(eq(s.visits.userId, user.id), isNull(s.visits.checkoutAt))).for("update");
  const direction = i.direction ?? (open ? "out" : "in");

  if (direction === "out") {
    if (!open || (i.review && i.at < open.checkinAt)) {
      // Offline/manual "out" that matches no open visit, or comes before it (R7): kept for the manager, nothing closed.
      const ev = await insertEvent(tx, i, "out");
      const target = open ?? (await tx.select().from(s.visits).where(and(eq(s.visits.userId, user.id),
        sql`(${s.visits.checkinAt} AT TIME ZONE 'Africa/Tripoli')::date = ${localDate(i.at)}::date`)).orderBy(desc(s.visits.checkinAt)).limit(1))[0];
      const reason = open ? "out_before_checkin" : "checkout_without_visit";
      if (target) await flag(tx, target.id, reason);
      if (!i.review) throw new ApiError(409, "not_inside", "This person is not checked in.");
      return { ...base, direction: "out", accessEventId: ev, visitId: target?.id ?? null, bookingId: null, subscriptionId: null, needsReview: reason };
    }
    const [settings] = await tx.select({ min: s.settings.minVisitSeconds }).from(s.settings);
    if (i.live && i.at.getTime() - open.checkinAt.getTime() < (settings?.min ?? 60) * 1000) {
      throw new ApiError(409, "too_soon", "Checked in a moment ago: a double scan is not a check-out.");
    }
    const ev = await insertEvent(tx, i, "out");
    await tx.update(s.visits).set({
      checkoutAt: i.at > open.checkinAt ? i.at : open.checkinAt, checkoutType: i.live ? "tap" : "staff", checkoutEventId: ev,
    }).where(eq(s.visits.id, open.id));
    return { ...base, direction: "out", accessEventId: ev, visitId: open.id, bookingId: open.bookingId, subscriptionId: open.subscriptionId };
  }

  // in
  if (open) {
    // Only offline/manual reach here (a live tap toggles): kept, and the open visit is flagged.
    const ev = await insertEvent(tx, i, "in");
    await flag(tx, open.id, "double_checkin");
    if (!i.review) throw new ApiError(409, "already_inside", "This person is already checked in.");
    return { ...base, direction: "in", accessEventId: ev, visitId: open.id, bookingId: open.bookingId, subscriptionId: open.subscriptionId, needsReview: "double_checkin" };
  }
  if (i.review) {
    const [last] = await tx.select({ id: s.visits.id, checkoutAt: s.visits.checkoutAt }).from(s.visits)
      .where(and(eq(s.visits.userId, user.id), isNotNull(s.visits.checkoutAt))).orderBy(desc(s.visits.checkoutAt)).limit(1);
    if (last?.checkoutAt && i.at < last.checkoutAt) {
      const ev = await insertEvent(tx, i, "in");
      await flag(tx, last.id, "in_before_checkout"); // R7: an older offline "in" must not reopen anything
      return { ...base, direction: "in", accessEventId: ev, visitId: last.id, bookingId: null, subscriptionId: null, needsReview: "in_before_checkout" };
    }
  }

  let ent: Entitlement;
  let denial: string | null = null;
  try {
    if (isSuspended(user, i.at)) throw new ApiError(403, "suspended", "This account is suspended.");
    ent = await tx.transaction((sp) => entitlement(sp, user, i.at, i.bookingAttendeeId ?? null));
  } catch (err) {
    if (!(err instanceof ApiError) || !i.review) throw err;
    denial = err.code; // staff let the person in; the manager reviews it
    ent = { bookingId: null, subscriptionId: null, autoBookedSeat: false };
  }
  const ev = await insertEvent(tx, i, "in");
  const [visit] = await tx.insert(s.visits).values({
    userId: user.id, bookingId: ent.bookingId, subscriptionId: ent.subscriptionId, checkinEventId: ev, checkinAt: i.at,
    needsReview: !!denial, reviewReason: denial,
  }).returning({ id: s.visits.id });
  if (ent.bookingId) {
    await tx.update(s.bookings).set({ status: "checked_in" }).where(and(eq(s.bookings.id, ent.bookingId), eq(s.bookings.status, "confirmed")));
  }
  return { ...base, direction: "in", accessEventId: ev, visitId: visit.id, ...ent, ...(denial ? { needsReview: denial } : {}) };
}

/** A database refusal during a check-in, as the API error it means. */
export function checkinPgError(err: unknown): ApiError | null {
  const pg = pgError(err);
  if (pg?.code !== "23505") return null;
  const c = pg.constraint ?? "";
  if (c.includes("client_event")) return new ApiError(409, "duplicate_event", "This event was already received.");
  if (c.includes("qr_step")) return new ApiError(409, "qr_used", "This QR code was already used.");
  if (c.includes("visits_one_open")) return new ApiError(409, "already_inside", "This person is already checked in.");
  return null;
}

/** Stores a refused attempt in its own transaction (the attempt's own transaction has rolled back) and returns its id. */
export async function storeDenied(db: Db, i: Partial<AdmitInput> & { method: Method; at: Date }, reason: string, direction: "in" | "out" = "in") {
  return withActor(db, i.staffId ?? null, async (tx) => {
    const [ev] = await tx.insert(s.accessEvents).values({
      checkinPointId: i.checkinPointId ?? null, attendanceDeviceId: i.attendanceDeviceId ?? null, bookingAttendeeId: i.bookingAttendeeId ?? null,
      method: i.method, userId: i.userId ?? null, direction, result: "denied", denyReason: reason,
      staffId: i.staffId ?? null, manualReason: i.staffId ? (i.manualReason ?? "manual") : null, occurredAt: i.at,
    }).returning({ id: s.accessEvents.id });
    return ev.id;
  });
}

const attempts = new Map<string, number[]>();

/**
 * Allows `limit` attempts per window for one actor and one kind of attempt, and answers a flood with 429 before anything is
 * written, so a stuck scanner or a script cannot fill the access log. It lives in this process: with several server
 * processes each keeps its own count.
 */
export function takeAttempt(kind: string, actorId: string, now: Date, limit: number, windowMs = 60_000) {
  const key = `${kind}:${actorId}`;
  const t = now.getTime();
  const hits = (attempts.get(key) ?? []).filter((x) => x > t - windowMs && x <= t);
  if (hits.length >= limit) {
    attempts.set(key, hits);
    throw new ApiError(429, "rate_limited", "Too many attempts. Wait a little.");
  }
  hits.push(t);
  attempts.set(key, hits);
  if (attempts.size > 10_000) for (const [k, v] of attempts) if (!v.some((x) => x > t - windowMs)) attempts.delete(k);
}

/**
 * Runs `fn` and, if it is refused, records the refusal and adds its id to the error (`details.accessEventId`).
 * Codes in `unrecorded` are refused without a record: they name nobody, so the row would only be noise.
 */
export async function recordRefusal<T>(
  db: Db, i: Partial<AdmitInput> & { method: Method; at: Date }, fn: () => Promise<T>, unrecorded: readonly string[] = [],
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    const api = err instanceof ApiError ? err : checkinPgError(err);
    if (!api) throw err;
    const stored = typeof api.details === "object" && api.details && "accessEventId" in api.details;
    if (!stored && api.code !== "duplicate_event" && api.code !== "validation_error" && !unrecorded.includes(api.code)) {
      const id = await storeDenied(db, i, api.code);
      api.details = { ...(typeof api.details === "object" && api.details ? api.details : {}), accessEventId: id };
    }
    throw api;
  }
}

/** A live check-in: admission in one transaction; a refusal is recorded. */
export function liveCheckin(db: Db, actorId: string | null, i: AdmitInput) {
  return recordRefusal(db, i, () => withActor(db, actorId, (tx) => admit(tx, i)));
}

/** Whether a client event id was already stored (and its result), for idempotent resends. */
export async function knownEvent(q: Db | Tx, clientEventId: string) {
  const [ev] = await q.select({ id: s.accessEvents.id }).from(s.accessEvents).where(eq(s.accessEvents.clientEventId, clientEventId));
  if (!ev) return null;
  const [v] = await q.select({ id: s.visits.id }).from(s.visits)
    .where(or(eq(s.visits.checkinEventId, ev.id), eq(s.visits.checkoutEventId, ev.id)));
  return { accessEventId: ev.id, visitId: v?.id ?? null };
}
