// Attendance: activated phones, the NFC tag, every tap or scan, visits, strikes and the audit trail.
import { sql } from "drizzle-orm";
import {
  bigint, bigserial, boolean, check, index, jsonb, pgTable, text, timestamp, unique, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import {
  accessDirection, accessMethod, accessResult, bytea, challengePurpose, checkoutType, createdAt, recordStatus, strikeLevel,
} from "./_shared";
import { user } from "./auth";
import { bookingAttendees, bookings, subscriptions } from "./bookings";

export const attendanceDevices = pgTable(
  "attendance_devices",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text().notNull().references(() => user.id),
    // WebAuthn passkey created on the reception activation screen. The private key never leaves the phone.
    passkeyCredentialId: text().notNull().unique(),
    passkeyPublicKey: bytea().notNull(),
    passkeySignCount: bigint({ mode: "number" }).notNull().default(0),
    passkeyTransports: text(), // comma-separated WebAuthn transports, for allowCredentials
    credentialBackedUp: boolean().notNull().default(false), // a synced passkey (iCloud, Google); shown to reception
    credentialDeviceType: text(), // singleDevice or multiDevice
    qrSecretEnc: bytea().notNull(), // seed for the 30-second one-time QR
    activatedBy: text().notNull().references(() => user.id),
    activatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp({ withTimezone: true }),
    revokedReason: text(),
  },
  (t) => [
    uniqueIndex("attendance_devices_one_active_per_user").on(t.userId).where(sql`${t.revokedAt} IS NULL`),
  ],
);

export const checkinPoints = pgTable("checkin_points", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  tagUid: text().notNull().unique(),
  sunKeyEnc: bytea(), // set when the NTAG 424 DNA tag is provisioned
  lastSunCounter: bigint({ mode: "number" }).notNull().default(0),
  status: recordStatus().notNull().default("active"),
  createdAt: createdAt(),
});

export const accessEvents = pgTable(
  "access_events",
  {
    id: uuid().primaryKey().defaultRandom(),
    clientEventId: uuid().unique(), // offline reception resend is ignored
    checkinPointId: uuid().references(() => checkinPoints.id),
    attendanceDeviceId: uuid().references(() => attendanceDevices.id),
    bookingAttendeeId: uuid().references(() => bookingAttendees.id), // guest pass
    method: accessMethod().notNull(),
    qrStep: bigint({ mode: "number" }),
    userId: text().references(() => user.id),
    direction: accessDirection().notNull(),
    result: accessResult().notNull(),
    denyReason: text(),
    staffId: text().references(() => user.id), // manual entries
    manualReason: text(),
    occurredAt: timestamp({ withTimezone: true }).notNull(),
    receivedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // A QR step works once per device.
    unique("access_events_device_qr_step_key").on(t.attendanceDeviceId, t.qrStep),
    // A guest pass QR step works once too.
    unique("access_events_attendee_qr_step_key").on(t.bookingAttendeeId, t.qrStep),
    check("access_events_one_credential", sql`NOT (${t.attendanceDeviceId} IS NOT NULL AND ${t.bookingAttendeeId} IS NOT NULL)`),
    check("access_events_staff_methods", sql`${t.method} NOT IN ('manual', 'offline_sync') OR ${t.staffId} IS NOT NULL`),
    check("access_events_denied_reason", sql`${t.result} = 'granted' OR ${t.denyReason} IS NOT NULL`),
    check("access_events_manual_reason", sql`${t.staffId} IS NULL OR ${t.manualReason} IS NOT NULL`),
    check("access_events_granted_has_user", sql`${t.result} = 'denied' OR ${t.userId} IS NOT NULL`),
    index("access_events_user_idx").on(t.userId, t.occurredAt),
  ],
);

export const visits = pgTable(
  "visits",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text().notNull().references(() => user.id),
    bookingId: uuid().references(() => bookings.id),
    subscriptionId: uuid().references(() => subscriptions.id),
    checkinEventId: uuid().references(() => accessEvents.id),
    checkoutEventId: uuid().references(() => accessEvents.id),
    checkinAt: timestamp({ withTimezone: true }).notNull(),
    checkoutAt: timestamp({ withTimezone: true }),
    checkoutType: checkoutType(),
    needsReview: boolean().notNull().default(false),
    reviewReason: text(), // why the manager must look at it (offline sync)
    reviewedBy: text().references(() => user.id),
    reviewedAt: timestamp({ withTimezone: true }),
    reviewNote: text(),
  },
  (t) => [
    // One open visit per person: this is also the "who is inside now" list.
    uniqueIndex("visits_one_open_per_user").on(t.userId).where(sql`${t.checkoutAt} IS NULL`),
    check("visits_checkout_after_checkin", sql`${t.checkoutAt} IS NULL OR ${t.checkoutAt} >= ${t.checkinAt}`),
    check("visits_checkout_type", sql`(${t.checkoutAt} IS NULL) = (${t.checkoutType} IS NULL)`),
    check("visits_review_reason", sql`NOT ${t.needsReview} OR ${t.reviewReason} IS NOT NULL`),
    check("visits_reviewed", sql`(${t.reviewedBy} IS NULL) = (${t.reviewedAt} IS NULL)`),
    index("visits_checkin_at_idx").on(t.checkinAt),
  ],
);

export const sharingStrikes = pgTable(
  "sharing_strikes",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text().notNull().references(() => user.id),
    level: strikeLevel().notNull(),
    accessEventId: uuid().references(() => accessEvents.id),
    note: text(),
    createdBy: text().references(() => user.id), // null when the API detected it
    confirmedBy: text().references(() => user.id), // the manager
    confirmedAt: timestamp({ withTimezone: true }),
    dismissedBy: text().references(() => user.id),
    dismissedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    check("sharing_strikes_confirmed", sql`(${t.confirmedBy} IS NULL) = (${t.confirmedAt} IS NULL)`),
    check("sharing_strikes_dismissed", sql`(${t.dismissedBy} IS NULL) = (${t.dismissedAt} IS NULL)`),
    check("sharing_strikes_one_outcome", sql`${t.confirmedAt} IS NULL OR ${t.dismissedAt} IS NULL`),
    uniqueIndex("sharing_strikes_one_per_event").on(t.accessEventId).where(sql`${t.accessEventId} IS NOT NULL`),
    index("sharing_strikes_user_idx").on(t.userId),
  ],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial({ mode: "number" }).primaryKey(),
    actorId: text().references(() => user.id), // null for the system and the worker
    entity: text().notNull(),
    entityId: text().notNull(),
    action: text().notNull(),
    before: jsonb(),
    after: jsonb(),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "audit_log_action",
      sql`${t.action} IN ('create', 'update', 'delete', 'view_national_id', 'manual_checkin')`,
    ),
    index("audit_log_entity_idx").on(t.entity, t.entityId),
  ],
);

// One-time tokens and WebAuthn challenges: phone activation, NFC check-in, unlocking the rotating QR.
export const attendanceChallenges = pgTable(
  "attendance_challenges",
  {
    id: uuid().primaryKey().defaultRandom(),
    purpose: challengePurpose().notNull(),
    userId: text().notNull().references(() => user.id),
    staffId: text().references(() => user.id), // who started an activation
    tokenHash: text().unique(), // activation token, stored as sha256 only
    challenge: text().notNull(),
    checkinPointId: uuid().references(() => checkinPoints.id),
    sessionId: text(), // the account session that asked; the answer must come from the same session
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    check("attendance_challenges_activation", sql`${t.purpose} <> 'activation' OR (${t.staffId} IS NOT NULL AND ${t.tokenHash} IS NOT NULL)`),
    index("attendance_challenges_user_idx").on(t.userId, t.purpose),
  ],
);
