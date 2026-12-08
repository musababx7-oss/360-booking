CREATE TYPE "public"."access_method" AS ENUM('nfc', 'qr', 'guest_pass', 'manual', 'offline_sync');--> statement-breakpoint
CREATE TYPE "public"."challenge_purpose" AS ENUM('activation', 'checkin_nfc', 'pass_unlock');--> statement-breakpoint
CREATE TYPE "public"."credit_reason" AS ENUM('refund', 'late_payment', 'payment', 'payout');--> statement-breakpoint
CREATE TYPE "public"."extension_status" AS ENUM('pending_payment', 'paid', 'expired');--> statement-breakpoint
CREATE TYPE "public"."payment_purpose" AS ENUM('booking', 'subscription', 'extension', 'print');--> statement-breakpoint
CREATE TYPE "public"."payout_method" AS ENUM('cash', 'bank');--> statement-breakpoint
ALTER TYPE "public"."payment_method" ADD VALUE 'credit';--> statement-breakpoint
CREATE TABLE "booking_extensions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"old_ends_at" timestamp with time zone NOT NULL,
	"new_ends_at" timestamp with time zone NOT NULL,
	"minutes" integer NOT NULL,
	"price" numeric(10, 2) NOT NULL,
	"status" "extension_status" DEFAULT 'pending_payment' NOT NULL,
	"pay_by" timestamp with time zone NOT NULL,
	"paid_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_extensions_period" CHECK ("booking_extensions"."new_ends_at" > "booking_extensions"."old_ends_at"),
	CONSTRAINT "booking_extensions_minutes" CHECK ("booking_extensions"."minutes" > 0),
	CONSTRAINT "booking_extensions_price" CHECK ("booking_extensions"."price" > 0),
	CONSTRAINT "booking_extensions_paid_at" CHECK (("booking_extensions"."status" = 'paid') = ("booking_extensions"."paid_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "credit_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"amount" numeric(10, 2) NOT NULL,
	"reason" "credit_reason" NOT NULL,
	"booking_id" uuid,
	"subscription_id" uuid,
	"payment_id" uuid,
	"payout_method" "payout_method",
	"shift_id" uuid,
	"reference" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credit_entries_amount" CHECK ("credit_entries"."amount" <> 0),
	CONSTRAINT "credit_entries_reason" CHECK (("credit_entries"."reason" IN ('refund', 'late_payment') AND "credit_entries"."amount" > 0)
          OR ("credit_entries"."reason" = 'payment' AND "credit_entries"."amount" < 0 AND "credit_entries"."payment_id" IS NOT NULL)
          OR ("credit_entries"."reason" = 'payout' AND "credit_entries"."amount" < 0 AND "credit_entries"."payout_method" IS NOT NULL AND "credit_entries"."created_by" IS NOT NULL
              AND ("credit_entries"."payout_method" <> 'cash' OR "credit_entries"."shift_id" IS NOT NULL)
              AND ("credit_entries"."payout_method" <> 'bank' OR "credit_entries"."reference" IS NOT NULL))),
	CONSTRAINT "credit_entries_payout_fields" CHECK ("credit_entries"."reason" = 'payout' OR ("credit_entries"."payout_method" IS NULL AND "credit_entries"."shift_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "attendance_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"purpose" "challenge_purpose" NOT NULL,
	"user_id" text NOT NULL,
	"staff_id" text,
	"token_hash" text,
	"challenge" text NOT NULL,
	"checkin_point_id" uuid,
	"session_id" text,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_challenges_tokenHash_unique" UNIQUE("token_hash"),
	CONSTRAINT "attendance_challenges_activation" CHECK ("attendance_challenges"."purpose" <> 'activation' OR ("attendance_challenges"."staff_id" IS NOT NULL AND "attendance_challenges"."token_hash" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "settings" DROP CONSTRAINT "settings_values_valid";--> statement-breakpoint
ALTER TABLE "payments" DROP CONSTRAINT "payments_one_target";--> statement-breakpoint
ALTER TABLE "usage_entries" ALTER COLUMN "subscription_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "national_id_hmac" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "release_seats" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "pass_unlock_min" integer DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "checkin_early_min" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "offline_max_age_min" integer;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "strike_expiry_days" integer;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "min_visit_seconds" integer DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "sub_pay_hold_min" integer DEFAULT 15 NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_attendees" ADD COLUMN "accepted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booking_attendees" ADD COLUMN "revoked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "restored_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "purpose" "payment_purpose";--> statement-breakpoint
-- Existing payments: a booking or a subscription payment.
UPDATE "payments" SET "purpose" = CASE WHEN "booking_id" IS NOT NULL THEN 'booking'::payment_purpose ELSE 'subscription'::payment_purpose END;--> statement-breakpoint
ALTER TABLE "payments" ALTER COLUMN "purpose" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "extension_id" uuid;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "dpay_checkout_url" text;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "credited_amount" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "superseded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "usage_entries" ADD COLUMN "user_id" text;--> statement-breakpoint
UPDATE "usage_entries" u SET "user_id" = s."user_id" FROM "subscriptions" s WHERE s."id" = u."subscription_id";--> statement-breakpoint
ALTER TABLE "usage_entries" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "access_events" ADD COLUMN "booking_attendee_id" uuid;--> statement-breakpoint
ALTER TABLE "access_events" ADD COLUMN "method" "access_method";--> statement-breakpoint
UPDATE "access_events" SET "method" = CASE WHEN "staff_id" IS NOT NULL THEN 'manual'::access_method WHEN "qr_step" IS NOT NULL THEN 'qr'::access_method ELSE 'nfc'::access_method END;--> statement-breakpoint
ALTER TABLE "access_events" ALTER COLUMN "method" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "attendance_devices" ADD COLUMN "passkey_transports" text;--> statement-breakpoint
ALTER TABLE "attendance_devices" ADD COLUMN "credential_backed_up" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "attendance_devices" ADD COLUMN "credential_device_type" text;--> statement-breakpoint
ALTER TABLE "attendance_devices" ADD COLUMN "revoked_reason" text;--> statement-breakpoint
ALTER TABLE "sharing_strikes" ADD COLUMN "dismissed_by" text;--> statement-breakpoint
ALTER TABLE "sharing_strikes" ADD COLUMN "dismissed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "review_reason" text;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "reviewed_by" text;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "review_note" text;--> statement-breakpoint
UPDATE "visits" SET "review_reason" = 'flagged before review reasons existed' WHERE "needs_review";--> statement-breakpoint
ALTER TABLE "booking_extensions" ADD CONSTRAINT "booking_extensions_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_extensions" ADD CONSTRAINT "booking_extensions_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_subscription_id_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_challenges" ADD CONSTRAINT "attendance_challenges_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_challenges" ADD CONSTRAINT "attendance_challenges_staff_id_user_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_challenges" ADD CONSTRAINT "attendance_challenges_checkin_point_id_checkin_points_id_fk" FOREIGN KEY ("checkin_point_id") REFERENCES "public"."checkin_points"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "booking_extensions_one_pending" ON "booking_extensions" USING btree ("booking_id") WHERE "booking_extensions"."status" = 'pending_payment';--> statement-breakpoint
CREATE UNIQUE INDEX "credit_entries_one_refund_per_booking" ON "credit_entries" USING btree ("booking_id") WHERE "credit_entries"."reason" = 'refund';--> statement-breakpoint
CREATE UNIQUE INDEX "credit_entries_one_per_payment" ON "credit_entries" USING btree ("payment_id") WHERE "credit_entries"."reason" IN ('payment', 'late_payment');--> statement-breakpoint
CREATE INDEX "credit_entries_user_idx" ON "credit_entries" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "credit_entries_shift_idx" ON "credit_entries" USING btree ("shift_id");--> statement-breakpoint
CREATE INDEX "attendance_challenges_user_idx" ON "attendance_challenges" USING btree ("user_id","purpose");--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_extension_id_booking_extensions_id_fk" FOREIGN KEY ("extension_id") REFERENCES "public"."booking_extensions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_entries" ADD CONSTRAINT "usage_entries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_booking_attendee_id_booking_attendees_id_fk" FOREIGN KEY ("booking_attendee_id") REFERENCES "public"."booking_attendees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sharing_strikes" ADD CONSTRAINT "sharing_strikes_dismissed_by_user_id_fk" FOREIGN KEY ("dismissed_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_reviewed_by_user_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payments_one_pending_dpay_booking" ON "payments" USING btree ("booking_id") WHERE "payments"."method" = 'dpay' AND "payments"."status" = 'pending' AND "payments"."purpose" = 'booking';--> statement-breakpoint
CREATE UNIQUE INDEX "payments_one_pending_dpay_subscription" ON "payments" USING btree ("subscription_id") WHERE "payments"."method" = 'dpay' AND "payments"."status" = 'pending' AND "payments"."purpose" = 'subscription';--> statement-breakpoint
CREATE UNIQUE INDEX "payments_one_pending_dpay_extension" ON "payments" USING btree ("extension_id") WHERE "payments"."method" = 'dpay' AND "payments"."status" = 'pending' AND "payments"."purpose" = 'extension';--> statement-breakpoint
CREATE UNIQUE INDEX "sharing_strikes_one_per_event" ON "sharing_strikes" USING btree ("access_event_id") WHERE "sharing_strikes"."access_event_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_nationalIdHmac_unique" UNIQUE("national_id_hmac");--> statement-breakpoint
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_attendee_qr_step_key" UNIQUE("booking_attendee_id","qr_step");--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_values_valid" CHECK ("settings"."release_after_min" > 0 AND "settings"."restore_window_min" >= 0 AND "settings"."pay_hold_min" > 0
          AND "settings"."extra_page_price" >= 0 AND "settings"."extra_room_hour_price" >= 0 AND "settings"."suspension_days" > 0
          AND "settings"."pass_unlock_min" > 0 AND "settings"."checkin_early_min" >= 0 AND "settings"."sub_pay_hold_min" > 0 AND "settings"."min_visit_seconds" > 0
          AND ("settings"."offline_max_age_min" IS NULL OR "settings"."offline_max_age_min" > 0)
          AND ("settings"."strike_expiry_days" IS NULL OR "settings"."strike_expiry_days" > 0));--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_target" CHECK (("payments"."purpose" = 'booking' AND "payments"."booking_id" IS NOT NULL AND "payments"."subscription_id" IS NULL AND "payments"."extension_id" IS NULL)
          OR ("payments"."purpose" = 'subscription' AND "payments"."subscription_id" IS NOT NULL AND "payments"."booking_id" IS NULL AND "payments"."extension_id" IS NULL)
          OR ("payments"."purpose" = 'extension' AND "payments"."booking_id" IS NOT NULL AND "payments"."extension_id" IS NOT NULL AND "payments"."subscription_id" IS NULL)
          OR ("payments"."purpose" = 'print' AND "payments"."booking_id" IS NULL AND "payments"."extension_id" IS NULL));--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_credited_amount" CHECK ("payments"."credited_amount" IS NULL OR ("payments"."credited_amount" > 0 AND "payments"."credited_amount" <= "payments"."amount"));--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_credit_paid_charge" CHECK ("payments"."method" <> 'credit' OR ("payments"."kind" = 'charge' AND "payments"."status" = 'paid'));--> statement-breakpoint
ALTER TABLE "usage_entries" ADD CONSTRAINT "usage_entries_subscription" CHECK ("usage_entries"."subscription_id" IS NOT NULL OR "usage_entries"."kind" = 'print_pages');--> statement-breakpoint
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_one_credential" CHECK (NOT ("access_events"."attendance_device_id" IS NOT NULL AND "access_events"."booking_attendee_id" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_staff_methods" CHECK ("access_events"."method" NOT IN ('manual', 'offline_sync') OR "access_events"."staff_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "sharing_strikes" ADD CONSTRAINT "sharing_strikes_dismissed" CHECK (("sharing_strikes"."dismissed_by" IS NULL) = ("sharing_strikes"."dismissed_at" IS NULL));--> statement-breakpoint
ALTER TABLE "sharing_strikes" ADD CONSTRAINT "sharing_strikes_one_outcome" CHECK ("sharing_strikes"."confirmed_at" IS NULL OR "sharing_strikes"."dismissed_at" IS NULL);--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_review_reason" CHECK (NOT "visits"."needs_review" OR "visits"."review_reason" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_reviewed" CHECK (("visits"."reviewed_by" IS NULL) = ("visits"."reviewed_at" IS NULL));