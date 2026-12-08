// Booking an unassigned seat for a day: shared by POST /bookings and the tap-in auto-seat (Q3).
import { and, asc, eq, gt, inArray, lt, notExists, sql } from "drizzle-orm";
import * as s from "@db/schema";
import { ApiError, pgError } from "./errors";
import { ACTIVE_BOOKING, openingWindow, usableSubscription } from "./rules";
import type { Tx } from "../types";

/**
 * Picks a free active seat for the local `date` and books it on the subscription. One seat per person per day
 * (also a database constraint). Throws 409 `already_booked` or 409 `full`.
 */
export async function bookSeatForDay(
  tx: Tx,
  o: { userId: string; subscriptionId: string; date: string; now: Date; source: "online" | "walk_in" },
) {
  const win = await openingWindow(tx, o.date);
  if (win.closesAt <= o.now) throw new ApiError(422, "past", "The space has closed for today.");
  const sub = await usableSubscription(tx, o.subscriptionId, o.userId, win.opensAt, win.closesAt);
  const sameDay = and(
    inArray(s.bookings.status, [...ACTIVE_BOOKING]),
    lt(s.bookings.startsAt, win.closesAt), gt(s.bookings.endsAt, win.opensAt),
  );

  const [already] = await tx.select({ id: s.bookings.id }).from(s.bookings)
    .where(and(eq(s.bookings.userId, o.userId), eq(s.bookings.kind, "seat"), sameDay));
  if (already) throw new ApiError(409, "already_booked", "This person already has a seat that day.");

  const free = await tx.select({ id: s.spaces.id }).from(s.spaces)
    .where(and(
      eq(s.spaces.kind, "seat"), eq(s.spaces.status, "active"),
      notExists(tx.select({ one: sql`1` }).from(s.bookings).where(and(sql`${s.bookings.spaceId} = ${s.spaces.id}`, sameDay))),
    ))
    .orderBy(asc(s.spaces.name))
    .limit(5);

  // Another request may take the same seat at the same moment: the EXCLUDE constraint refuses it, try the next.
  for (const seat of free) {
    try {
      const [b] = await tx.transaction((sp) => sp.insert(s.bookings).values({
        kind: "seat", spaceId: seat.id, userId: o.userId, subscriptionId: sub.id,
        startsAt: win.opensAt, endsAt: win.closesAt,
        status: sub.status === "active" ? "confirmed" : "pending_payment",
        paymentMethod: "included", price: 0, source: o.source,
      }).returning({ id: s.bookings.id, status: s.bookings.status }));
      return b;
    } catch (err) {
      const pg = pgError(err);
      if (pg?.code !== "23P01") throw err;
      // Two requests for the same person at once: the database keeps one seat per person.
      if (pg.constraint === "bookings_one_seat_per_user") {
        throw new ApiError(409, "already_booked", "This person already has a seat that day.");
      }
    }
  }
  throw new ApiError(409, "full", "No free seat that day.");
}
