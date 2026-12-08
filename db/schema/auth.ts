// Better Auth tables (user, session, account, verification) plus the platform's own user columns.
import { sql } from "drizzle-orm";
import { boolean, check, date, pgTable, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { bytea, createdAt, otpChannel, updatedAt, userRole, userStatus } from "./_shared";

export const user = pgTable(
  "user",
  {
    id: text().primaryKey(),
    name: text().notNull(),
    email: text().notNull().unique(),
    emailVerified: boolean().notNull().default(false),
    image: text(),
    phoneNumber: text().unique(),
    phoneNumberVerified: boolean().notNull().default(false),
    otpChannel: otpChannel().notNull().default("whatsapp"),
    role: userRole().notNull().default("subscriber"),
    status: userStatus().notNull().default("active"),
    suspendedUntil: timestamp({ withTimezone: true }),
    nationalIdEnc: bytea(),
    nationalIdLast4: varchar({ length: 4 }),
    nationalIdHmac: text().unique(), // keyed hash of the number: one account per national ID
    photoKey: text(),
    dateOfBirth: date(),
    guardianName: text(),
    guardianPhone: text(),
    guardianConsentAt: timestamp({ withTimezone: true }),
    privacyAcceptedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("user_national_id_last4_digits", sql`${t.nationalIdLast4} ~ '^[0-9]{4}$'`),
    check("user_suspension_has_end", sql`${t.status} <> 'suspended' OR ${t.suspendedUntil} IS NOT NULL`),
    check(
      "user_guardian_complete",
      sql`${t.guardianConsentAt} IS NULL OR (${t.guardianName} IS NOT NULL AND ${t.guardianPhone} IS NOT NULL)`,
    ),
  ],
);

export const session = pgTable("session", {
  id: text().primaryKey(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  token: text().notNull().unique(),
  ipAddress: text(),
  userAgent: text(),
  userId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const account = pgTable("account", {
  id: text().primaryKey(),
  accountId: text().notNull(),
  providerId: text().notNull(),
  userId: text().notNull().references(() => user.id, { onDelete: "cascade" }),
  accessToken: text(),
  refreshToken: text(),
  idToken: text(),
  accessTokenExpiresAt: timestamp({ withTimezone: true }),
  refreshTokenExpiresAt: timestamp({ withTimezone: true }),
  scope: text(),
  password: text(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const verification = pgTable("verification", {
  id: text().primaryKey(),
  identifier: text().notNull(),
  value: text().notNull(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});
