// Subscriptions, bookings, money and quota usage.
// The no-overlap EXCLUDE constraints and the cash trigger live in the custom SQL migration.
import { sql } from "drizzle-orm";
import {
  bigint, check, foreignKey, index, integer, numeric, pgTable, text, timestamp, unique, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import {
  attendeeMethod, bookingPaymentMethod, bookingSource, bookingStatus, createdAt, creditReason, extensionStatus, paymentKind,
  paymentMethod, paymentPurpose, paymentStatus, payoutMethod, spaceKind, subscriptionStatus, updatedAt, usageKind,
} from "./_shared";
import { user } from "./auth";
import { contractVersions, lockers, plans, spaces } from "./catalogue";

const money = () => numeric({ precision: 10, scale: 2, mode: "number" });

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text().notNull().references(() => user.id),
    planId: uuid().notNull().references(() => plans.id),
    startsAt: timestamp({ withTimezone: true }).notNull(),
    endsAt: timestamp({ withTimezone: true }).notNull(),
    status: subscriptionStatus().notNull().default("pending_payment"),
    payBy: timestamp({ withTimezone: true }), // an unpaid subscription is cancelled after this
    // Copied from the plan at purchase, so a later price change never touches this row.
    pricePaid: money().notNull(),
    printPagesQuota: integer().notNull(),
    roomMinutesQuota: integer().notNull(),
    deskSpaceId: uuid(),
    deskKind: spaceKind().notNull().default("desk"),
    lockerId: uuid().references(() => lockers.id),
    contractVersionId: uuid().references(() => contractVersions.id),
    contractAcceptedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // desk_space_id may only point at a space of kind 'desk'.
    foreignKey({
      name: "subscriptions_desk_fk",
      columns: [t.deskSpaceId, t.deskKind],
      foreignColumns: [spaces.id, spaces.kind],
    }),
    check("subscriptions_desk_kind", sql`${t.deskKind} = 'desk'`),
    check("subscriptions_period", sql`${t.endsAt} > ${t.startsAt}`),
    check("subscriptions_price", sql`${t.pricePaid} >= 0`),
    check("subscriptions_contract", sql`(${t.contractVersionId} IS NULL) = (${t.contractAcceptedAt} IS NULL)`),
    index("subscriptions_user_idx").on(t.userId),
    // One unpaid subscription per person, so unpaid ones cannot pile up and hold desks or lockers.
    uniqueIndex("subscriptions_one_pending_per_user").on(t.userId).where(sql`${t.status} = 'pending_payment'`),
    check("subscriptions_pending_pay_by", sql`${t.status} <> 'pending_payment' OR ${t.payBy} IS NOT NULL`),
  ],
);

export const bookings = pgTable(
  "bookings",
  {
    id: uuid().primaryKey().defaultRandom(),
    kind: spaceKind().notNull(),
    spaceId: uuid().notNull(),
    userId: text().notNull().references(() => user.id),
    subscriptionId: uuid().references(() => subscriptions.id), // null for a paid one-off
    startsAt: timestamp({ withTimezone: true }).notNull(),
    endsAt: timestamp({ withTimezone: true }).notNull(),
    attendees: integer(),
    status: bookingStatus().notNull().default("pending_payment"),
    paymentMethod: bookingPaymentMethod().notNull(),
    // Fixed when booked (and raised by a paid extension), so a later room price change never touches it. 0 when included.
    price: money().notNull(),
    cancelReason: text(),
    source: bookingSource().notNull().default("online"),
    payBy: timestamp({ withTimezone: true }),
    releasedAt: timestamp({ withTimezone: true }),
    restoredAt: timestamp({ withTimezone: true }), // a restored booking is never released again
    changedBy: text().references(() => user.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // The booking kind must match the space kind, so a fixed desk can never be booked by the day.
    foreignKey({
      name: "bookings_space_fk",
      columns: [t.spaceId, t.kind],
      foreignColumns: [spaces.id, spaces.kind],
    }),
    check("bookings_kind", sql`${t.kind} IN ('seat', 'room')`),
    check("bookings_period", sql`${t.endsAt} > ${t.startsAt}`),
    check(
      "bookings_attendees",
      sql`(${t.kind} = 'room' AND ${t.attendees} IS NOT NULL AND ${t.attendees} > 0) OR (${t.kind} = 'seat' AND ${t.attendees} IS NULL)`,
    ),
    check(
      "bookings_included_needs_subscription",
      sql`${t.paymentMethod} <> 'included' OR ${t.subscriptionId} IS NOT NULL`,
    ),
    check("bookings_price", sql`${t.price} >= 0 AND (${t.paymentMethod} <> 'included' OR ${t.price} = 0)`),
    check("bookings_released_at", sql`(${t.status} = 'released') = (${t.releasedAt} IS NOT NULL)`),
    index("bookings_user_idx").on(t.userId),
    index("bookings_starts_at_idx").on(t.startsAt),
  ],
);

export const bookingAttendees = pgTable(
  "booking_attendees",
  {
    id: uuid().primaryKey().defaultRandom(),
    bookingId: uuid().notNull().references(() => bookings.id),
    userId: text().references(() => user.id), // null until the guest registers
    inviteTokenHash: text().unique(),
    method: attendeeMethod().notNull(),
    acceptedAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    unique("booking_attendees_booking_user_key").on(t.bookingId, t.userId),
    check(
      "booking_attendees_identity",
      sql`${t.userId} IS NOT NULL OR ${t.inviteTokenHash} IS NOT NULL`,
    ),
  ],
);

export const shifts = pgTable(
  "shifts",
  {
    id: uuid().primaryKey().defaultRandom(),
    staffId: text().notNull().references(() => user.id),
    openedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp({ withTimezone: true }),
    expectedCash: money(),
    countedCash: money(),
  },
  (t) => [
    uniqueIndex("shifts_one_open_per_staff").on(t.staffId).where(sql`${t.closedAt} IS NULL`),
    check("shifts_close", sql`${t.closedAt} IS NULL OR (${t.closedAt} > ${t.openedAt} AND ${t.countedCash} IS NOT NULL)`),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: uuid().primaryKey().defaultRandom(),
    kind: paymentKind().notNull().default("charge"),
    userId: text().notNull().references(() => user.id),
    purpose: paymentPurpose().notNull(),
    bookingId: uuid().references(() => bookings.id),
    subscriptionId: uuid().references(() => subscriptions.id),
    extensionId: uuid().references(() => bookingExtensions.id),
    amount: money().notNull(),
    method: paymentMethod().notNull(),
    status: paymentStatus().notNull().default("pending"),
    dpaySessionId: text().unique(),
    dpayCheckoutUrl: text(),
    amountCharged: money(), // what DPay reports, fee included
    creditedAmount: money(), // the part of this payment that was turned into account credit; never counted as paid
    supersededAt: timestamp({ withTimezone: true }), // a pending DPay checkout dropped because the target was paid another way
    receiptNo: bigint({ mode: "number" }).unique(),
    staffId: text().references(() => user.id),
    shiftId: uuid().references(() => shifts.id),
    paidAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("payments_amount_positive", sql`${t.amount} > 0`),
    check(
      "payments_target",
      sql`(${t.purpose} = 'booking' AND ${t.bookingId} IS NOT NULL AND ${t.subscriptionId} IS NULL AND ${t.extensionId} IS NULL)
          OR (${t.purpose} = 'subscription' AND ${t.subscriptionId} IS NOT NULL AND ${t.bookingId} IS NULL AND ${t.extensionId} IS NULL)
          OR (${t.purpose} = 'extension' AND ${t.bookingId} IS NOT NULL AND ${t.extensionId} IS NOT NULL AND ${t.subscriptionId} IS NULL)
          OR (${t.purpose} = 'print' AND ${t.bookingId} IS NULL AND ${t.extensionId} IS NULL)`,
    ),
    check("payments_credited_amount", sql`${t.creditedAmount} IS NULL OR (${t.creditedAmount} > 0 AND ${t.creditedAmount} <= ${t.amount})`),
    check("payments_credit_paid_charge", sql`${t.method} <> 'credit' OR (${t.kind} = 'charge' AND ${t.status} = 'paid')`),
    // One open DPay checkout per thing being paid for.
    uniqueIndex("payments_one_pending_dpay_booking").on(t.bookingId)
      .where(sql`${t.method} = 'dpay' AND ${t.status} = 'pending' AND ${t.purpose} = 'booking'`),
    uniqueIndex("payments_one_pending_dpay_subscription").on(t.subscriptionId)
      .where(sql`${t.method} = 'dpay' AND ${t.status} = 'pending' AND ${t.purpose} = 'subscription'`),
    uniqueIndex("payments_one_pending_dpay_extension").on(t.extensionId)
      .where(sql`${t.method} = 'dpay' AND ${t.status} = 'pending' AND ${t.purpose} = 'extension'`),
    check(
      "payments_dpay_charge_has_session",
      sql`NOT (${t.method} = 'dpay' AND ${t.kind} = 'charge') OR ${t.dpaySessionId} IS NOT NULL`,
    ),
    check(
      "payments_cash_charge_complete",
      sql`NOT (${t.method} = 'cash' AND ${t.kind} = 'charge')
          OR (${t.staffId} IS NOT NULL AND ${t.shiftId} IS NOT NULL AND ${t.receiptNo} IS NOT NULL)`,
    ),
    check("payments_refund_by_staff", sql`${t.kind} <> 'refund' OR ${t.staffId} IS NOT NULL`),
    check("payments_paid_at", sql`${t.status} NOT IN ('paid', 'refunded') OR ${t.paidAt} IS NOT NULL`),
    index("payments_booking_idx").on(t.bookingId),
    index("payments_subscription_idx").on(t.subscriptionId),
    index("payments_shift_idx").on(t.shiftId),
  ],
);

export const usageEntries = pgTable(
  "usage_entries",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text().notNull().references(() => user.id),
    subscriptionId: uuid().references(() => subscriptions.id), // null for a print by someone without a plan
    kind: usageKind().notNull(),
    quantity: integer().notNull(),
    bookingId: uuid().references(() => bookings.id),
    paymentId: uuid().references(() => payments.id), // set when the entry is overage
    enteredBy: text().references(() => user.id),
    occurredAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    reversedAt: timestamp({ withTimezone: true }), // set when a cancelled booking gives its minutes back
  },
  (t) => [
    check("usage_entries_quantity", sql`${t.quantity} > 0`),
    check(
      "usage_entries_source",
      sql`(${t.kind} = 'room_minutes' AND ${t.bookingId} IS NOT NULL)
          OR (${t.kind} = 'print_pages' AND ${t.enteredBy} IS NOT NULL)`,
    ),
    check("usage_entries_subscription", sql`${t.subscriptionId} IS NOT NULL OR ${t.kind} = 'print_pages'`),
    index("usage_entries_subscription_idx").on(t.subscriptionId),
  ],
);

// Added time on an online-paid room booking. bookings.ends_at moves at once, so the EXCLUDE constraint holds the room;
// if the extension is not paid by pay_by, only the added time goes back (ends_at = old_ends_at).
export const bookingExtensions = pgTable(
  "booking_extensions",
  {
    id: uuid().primaryKey().defaultRandom(),
    bookingId: uuid().notNull().references(() => bookings.id),
    oldEndsAt: timestamp({ withTimezone: true }).notNull(),
    newEndsAt: timestamp({ withTimezone: true }).notNull(),
    minutes: integer().notNull(),
    price: money().notNull(),
    status: extensionStatus().notNull().default("pending_payment"),
    payBy: timestamp({ withTimezone: true }).notNull(),
    paidAt: timestamp({ withTimezone: true }),
    createdBy: text().references(() => user.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("booking_extensions_period", sql`${t.newEndsAt} > ${t.oldEndsAt}`),
    check("booking_extensions_minutes", sql`${t.minutes} > 0`),
    check("booking_extensions_price", sql`${t.price} > 0`),
    check("booking_extensions_paid_at", sql`(${t.status} = 'paid') = (${t.paidAt} IS NOT NULL)`),
    uniqueIndex("booking_extensions_one_pending").on(t.bookingId).where(sql`${t.status} = 'pending_payment'`),
  ],
);

// Account credit: refunds and late online payments go here; it pays for bookings, plans, extensions and prints.
// Append-only (trigger); the balance is the sum and a trigger keeps it at or above zero.
export const creditEntries = pgTable(
  "credit_entries",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text().notNull().references(() => user.id),
    amount: money().notNull(),
    reason: creditReason().notNull(),
    bookingId: uuid().references(() => bookings.id),
    subscriptionId: uuid().references(() => subscriptions.id),
    paymentId: uuid().references(() => payments.id),
    payoutMethod: payoutMethod(),
    shiftId: uuid().references(() => shifts.id),
    reference: text(),
    createdBy: text().references(() => user.id),
    createdAt: createdAt(),
  },
  (t) => [
    check("credit_entries_amount", sql`${t.amount} <> 0`),
    check(
      "credit_entries_reason",
      sql`(${t.reason} IN ('refund', 'late_payment') AND ${t.amount} > 0)
          OR (${t.reason} = 'payment' AND ${t.amount} < 0 AND ${t.paymentId} IS NOT NULL)
          OR (${t.reason} = 'payout' AND ${t.amount} < 0 AND ${t.payoutMethod} IS NOT NULL AND ${t.createdBy} IS NOT NULL
              AND (${t.payoutMethod} <> 'cash' OR ${t.shiftId} IS NOT NULL)
              AND (${t.payoutMethod} <> 'bank' OR ${t.reference} IS NOT NULL))`,
    ),
    check("credit_entries_payout_fields", sql`${t.reason} = 'payout' OR (${t.payoutMethod} IS NULL AND ${t.shiftId} IS NULL)`),
    // A booking is refunded into credit at most once.
    uniqueIndex("credit_entries_one_refund_per_booking").on(t.bookingId).where(sql`${t.reason} = 'refund'`),
    uniqueIndex("credit_entries_one_per_payment").on(t.paymentId).where(sql`${t.reason} IN ('payment', 'late_payment')`),
    index("credit_entries_user_idx").on(t.userId),
    index("credit_entries_shift_idx").on(t.shiftId),
  ],
);
