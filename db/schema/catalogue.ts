// Everything the manager edits: plans, contract text, spaces, lockers, rules and hours.
import { sql } from "drizzle-orm";
import {
  boolean, check, date, integer, numeric, pgTable, smallint, text, time, unique, uuid,
} from "drizzle-orm/pg-core";
import { createdAt, planKind, recordStatus, spaceKind, updatedAt } from "./_shared";

const money = () => numeric({ precision: 10, scale: 2, mode: "number" });

export const plans = pgTable(
  "plans",
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull().unique(),
    kind: planKind().notNull(),
    price: money().notNull(),
    durationDays: integer().notNull(),
    internetMbps: integer(),
    maxDevices: integer(), // null = unlimited
    printPagesQuota: integer().notNull().default(0),
    roomMinutesQuota: integer().notNull().default(0),
    includesLocker: boolean().notNull().default(false),
    includesDesk: boolean().notNull().default(false),
    deskAddonPrice: money(), // null = no desk add-on for this plan
    active: boolean().notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("plans_price_not_negative", sql`${t.price} >= 0`),
    check("plans_duration_positive", sql`${t.durationDays} > 0`),
    check("plans_quotas_not_negative", sql`${t.printPagesQuota} >= 0 AND ${t.roomMinutesQuota} >= 0`),
    check("plans_desk_addon_not_negative", sql`${t.deskAddonPrice} IS NULL OR ${t.deskAddonPrice} >= 0`),
  ],
);

export const contractVersions = pgTable("contract_versions", {
  id: uuid().primaryKey().defaultRandom(),
  version: integer().notNull().unique(),
  body: text().notNull(),
  effectiveFrom: date().notNull(),
  createdAt: createdAt(),
});

export const spaces = pgTable(
  "spaces",
  {
    id: uuid().primaryKey().defaultRandom(),
    kind: spaceKind().notNull(),
    name: text().notNull().unique(),
    capacity: integer().notNull().default(1),
    slotMinutes: integer(),
    minMinutes: integer(),
    maxMinutes: integer(),
    dailyCapMinutes: integer(),
    hourlyPrice: money(),
    status: recordStatus().notNull().default("active"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Target of the composite foreign keys from bookings and subscriptions.
    unique("spaces_id_kind_key").on(t.id, t.kind),
    check("spaces_capacity_positive", sql`${t.capacity} > 0`),
    check(
      "spaces_room_rules",
      sql`(${t.kind} = 'room'
            AND num_nonnulls(${t.slotMinutes}, ${t.minMinutes}, ${t.maxMinutes}, ${t.dailyCapMinutes}, ${t.hourlyPrice}) = 5
            AND ${t.slotMinutes} IN (30, 60)
            AND ${t.minMinutes} >= ${t.slotMinutes}
            AND ${t.minMinutes} % ${t.slotMinutes} = 0
            AND ${t.maxMinutes} % ${t.slotMinutes} = 0
            AND ${t.maxMinutes} >= ${t.minMinutes}
            AND ${t.dailyCapMinutes} >= ${t.minMinutes}
            AND ${t.hourlyPrice} >= 0)
       OR (${t.kind} <> 'room'
            AND num_nonnulls(${t.slotMinutes}, ${t.minMinutes}, ${t.maxMinutes}, ${t.dailyCapMinutes}, ${t.hourlyPrice}) = 0)`,
    ),
  ],
);

export const lockers = pgTable("lockers", {
  id: uuid().primaryKey().defaultRandom(),
  number: text().notNull().unique(),
  status: recordStatus().notNull().default("active"),
  createdAt: createdAt(),
});

export const settings = pgTable(
  "settings",
  {
    id: boolean().primaryKey().default(true), // a single row
    releaseAfterMin: integer().notNull(),
    restoreWindowMin: integer().notNull(),
    payHoldMin: integer().notNull(),
    extraPagePrice: money().notNull(),
    extraRoomHourPrice: money().notNull(),
    suspensionDays: integer().notNull().default(7),
    releaseSeats: boolean().notNull().default(false), // the no-show release also frees seat days
    passUnlockMin: integer().notNull().default(5), // the QR keeps rotating this long after one passkey unlock
    checkinEarlyMin: integer().notNull().default(0), // room bookers and guests may check in this early
    offlineMaxAgeMin: integer(), // oldest offline event accepted; null = same local day only
    strikeExpiryDays: integer(), // confirmed strikes older than this stop counting; null = never
    minVisitSeconds: integer().notNull().default(60), // an out this soon after the in is a double scan, not a check-out
    subPayHoldMin: integer().notNull().default(15), // pay-by of an unpaid subscription (payHoldMin is for rooms)
    // The Claude assistant: on or off per area, and how many messages one account may send a day.
    assistantMembers: boolean().notNull().default(true),
    assistantReception: boolean().notNull().default(true),
    assistantManager: boolean().notNull().default(true),
    assistantDailyMember: integer().notNull().default(30),
    assistantDailyStaff: integer().notNull().default(200),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("settings_single_row", sql`${t.id}`),
    check(
      "settings_values_valid",
      sql`${t.releaseAfterMin} > 0 AND ${t.restoreWindowMin} >= 0 AND ${t.payHoldMin} > 0
          AND ${t.extraPagePrice} >= 0 AND ${t.extraRoomHourPrice} >= 0 AND ${t.suspensionDays} > 0
          AND ${t.passUnlockMin} > 0 AND ${t.assistantDailyMember} >= 0 AND ${t.assistantDailyStaff} >= 0 AND ${t.checkinEarlyMin} >= 0 AND ${t.subPayHoldMin} > 0 AND ${t.minVisitSeconds} > 0
          AND (${t.offlineMaxAgeMin} IS NULL OR ${t.offlineMaxAgeMin} > 0)
          AND (${t.strikeExpiryDays} IS NULL OR ${t.strikeExpiryDays} > 0)`,
    ),
  ],
);

export const openingHours = pgTable(
  "opening_hours",
  {
    weekday: smallint().primaryKey(), // 0 = Sunday … 6 = Saturday
    opensAt: time(),
    closesAt: time(),
    closed: boolean().notNull().default(false),
  },
  (t) => [
    check("opening_hours_weekday_range", sql`${t.weekday} BETWEEN 0 AND 6`),
    check(
      "opening_hours_valid",
      sql`${t.closed} OR (${t.opensAt} IS NOT NULL AND ${t.closesAt} IS NOT NULL AND ${t.opensAt} < ${t.closesAt})`,
    ),
  ],
);

export const holidays = pgTable("holidays", {
  day: date().primaryKey(),
  reason: text().notNull(),
});

export const refundTiers = pgTable(
  "refund_tiers",
  {
    id: uuid().primaryKey().defaultRandom(),
    bookingKind: spaceKind().notNull(),
    minHoursBefore: integer().notNull(),
    refundPercent: integer().notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("refund_tiers_kind_hours_key").on(t.bookingKind, t.minHoursBefore),
    check("refund_tiers_kind", sql`${t.bookingKind} IN ('seat', 'room')`),
    check("refund_tiers_hours", sql`${t.minHoursBefore} >= 0`),
    check("refund_tiers_percent", sql`${t.refundPercent} BETWEEN 0 AND 100`),
  ],
);
