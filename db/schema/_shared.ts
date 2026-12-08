import { customType, pgEnum, timestamp } from "drizzle-orm/pg-core";

export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

export const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
export const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const userRole = pgEnum("user_role", ["subscriber", "guest", "reception", "manager"]);
export const userStatus = pgEnum("user_status", ["active", "suspended"]);
export const otpChannel = pgEnum("otp_channel", ["whatsapp", "sms"]);
export const planKind = pgEnum("plan_kind", ["daily", "monthly"]);
export const spaceKind = pgEnum("space_kind", ["seat", "desk", "room"]);
export const recordStatus = pgEnum("record_status", ["active", "maintenance", "removed"]);
export const subscriptionStatus = pgEnum("subscription_status", [
  "pending_payment", "active", "frozen", "expired", "cancelled",
]);
export const bookingStatus = pgEnum("booking_status", [
  "pending_payment", "confirmed", "checked_in", "completed", "released", "cancelled",
]);
export const bookingPaymentMethod = pgEnum("booking_payment_method", ["online", "cash", "included"]);
export const bookingSource = pgEnum("booking_source", ["online", "walk_in"]);
export const attendeeMethod = pgEnum("attendee_method", ["pre_registered", "at_door"]);
export const paymentKind = pgEnum("payment_kind", ["charge", "refund"]);
export const paymentMethod = pgEnum("payment_method", ["dpay", "cash", "credit"]);
export const paymentStatus = pgEnum("payment_status", ["pending", "paid", "failed", "refunded"]);
export const usageKind = pgEnum("usage_kind", ["print_pages", "room_minutes"]);
export const accessDirection = pgEnum("access_direction", ["in", "out"]);
export const accessResult = pgEnum("access_result", ["granted", "denied"]);
export const checkoutType = pgEnum("checkout_type", ["tap", "staff", "auto"]);
export const strikeLevel = pgEnum("strike_level", ["warning", "suspension", "termination"]);
export const challengePurpose = pgEnum("challenge_purpose", ["activation", "checkin_nfc", "pass_unlock"]);
export const accessMethod = pgEnum("access_method", ["nfc", "qr", "guest_pass", "manual", "offline_sync"]);
export const paymentPurpose = pgEnum("payment_purpose", ["booking", "subscription", "extension", "print"]);
export const creditReason = pgEnum("credit_reason", ["refund", "late_payment", "payment", "payout"]);
export const payoutMethod = pgEnum("payout_method", ["cash", "bank"]);
export const extensionStatus = pgEnum("extension_status", ["pending_payment", "paid", "expired"]);
