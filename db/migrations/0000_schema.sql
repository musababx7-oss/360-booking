CREATE TYPE "public"."access_direction" AS ENUM('in', 'out');--> statement-breakpoint
CREATE TYPE "public"."access_result" AS ENUM('granted', 'denied');--> statement-breakpoint
CREATE TYPE "public"."attendee_method" AS ENUM('pre_registered', 'at_door');--> statement-breakpoint
CREATE TYPE "public"."booking_payment_method" AS ENUM('online', 'cash', 'included');--> statement-breakpoint
CREATE TYPE "public"."booking_source" AS ENUM('online', 'walk_in');--> statement-breakpoint
CREATE TYPE "public"."booking_status" AS ENUM('pending_payment', 'confirmed', 'checked_in', 'completed', 'released', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."checkout_type" AS ENUM('tap', 'staff', 'auto');--> statement-breakpoint
CREATE TYPE "public"."otp_channel" AS ENUM('whatsapp', 'sms');--> statement-breakpoint
CREATE TYPE "public"."payment_kind" AS ENUM('charge', 'refund');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('dpay', 'cash');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('pending', 'paid', 'failed', 'refunded');--> statement-breakpoint
CREATE TYPE "public"."plan_kind" AS ENUM('daily', 'monthly');--> statement-breakpoint
CREATE TYPE "public"."record_status" AS ENUM('active', 'maintenance', 'removed');--> statement-breakpoint
CREATE TYPE "public"."space_kind" AS ENUM('seat', 'desk', 'room');--> statement-breakpoint
CREATE TYPE "public"."strike_level" AS ENUM('warning', 'suspension', 'termination');--> statement-breakpoint
CREATE TYPE "public"."subscription_status" AS ENUM('pending_payment', 'active', 'frozen', 'expired', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."usage_kind" AS ENUM('print_pages', 'room_minutes');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('subscriber', 'guest', 'reception', 'manager');--> statement-breakpoint
CREATE TYPE "public"."user_status" AS ENUM('active', 'suspended');--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"phone_number" text,
	"phone_number_verified" boolean DEFAULT false NOT NULL,
	"otp_channel" "otp_channel" DEFAULT 'whatsapp' NOT NULL,
	"role" "user_role" DEFAULT 'subscriber' NOT NULL,
	"status" "user_status" DEFAULT 'active' NOT NULL,
	"suspended_until" timestamp with time zone,
	"national_id_enc" "bytea",
	"national_id_last4" varchar(4),
	"photo_key" text,
	"date_of_birth" date,
	"guardian_name" text,
	"guardian_phone" text,
	"guardian_consent_at" timestamp with time zone,
	"privacy_accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email"),
	CONSTRAINT "user_phoneNumber_unique" UNIQUE("phone_number"),
	CONSTRAINT "user_national_id_last4_digits" CHECK ("user"."national_id_last4" ~ '^[0-9]{4}$'),
	CONSTRAINT "user_suspension_has_end" CHECK ("user"."status" <> 'suspended' OR "user"."suspended_until" IS NOT NULL),
	CONSTRAINT "user_guardian_complete" CHECK ("user"."guardian_consent_at" IS NULL OR ("user"."guardian_name" IS NOT NULL AND "user"."guardian_phone" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contract_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version" integer NOT NULL,
	"body" text NOT NULL,
	"effective_from" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contract_versions_version_unique" UNIQUE("version")
);
--> statement-breakpoint
CREATE TABLE "holidays" (
	"day" date PRIMARY KEY NOT NULL,
	"reason" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lockers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"status" "record_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lockers_number_unique" UNIQUE("number")
);
--> statement-breakpoint
CREATE TABLE "opening_hours" (
	"weekday" smallint PRIMARY KEY NOT NULL,
	"opens_at" time,
	"closes_at" time,
	"closed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "opening_hours_weekday_range" CHECK ("opening_hours"."weekday" BETWEEN 0 AND 6),
	CONSTRAINT "opening_hours_valid" CHECK ("opening_hours"."closed" OR ("opening_hours"."opens_at" IS NOT NULL AND "opening_hours"."closes_at" IS NOT NULL AND "opening_hours"."opens_at" < "opening_hours"."closes_at"))
);
--> statement-breakpoint
CREATE TABLE "plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"kind" "plan_kind" NOT NULL,
	"price" numeric(10, 2) NOT NULL,
	"duration_days" integer NOT NULL,
	"internet_mbps" integer,
	"max_devices" integer,
	"print_pages_quota" integer DEFAULT 0 NOT NULL,
	"room_minutes_quota" integer DEFAULT 0 NOT NULL,
	"includes_locker" boolean DEFAULT false NOT NULL,
	"includes_desk" boolean DEFAULT false NOT NULL,
	"desk_addon_price" numeric(10, 2),
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plans_name_unique" UNIQUE("name"),
	CONSTRAINT "plans_price_not_negative" CHECK ("plans"."price" >= 0),
	CONSTRAINT "plans_duration_positive" CHECK ("plans"."duration_days" > 0),
	CONSTRAINT "plans_quotas_not_negative" CHECK ("plans"."print_pages_quota" >= 0 AND "plans"."room_minutes_quota" >= 0),
	CONSTRAINT "plans_desk_addon_not_negative" CHECK ("plans"."desk_addon_price" IS NULL OR "plans"."desk_addon_price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "refund_tiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_kind" "space_kind" NOT NULL,
	"min_hours_before" integer NOT NULL,
	"refund_percent" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refund_tiers_kind_hours_key" UNIQUE("booking_kind","min_hours_before"),
	CONSTRAINT "refund_tiers_kind" CHECK ("refund_tiers"."booking_kind" IN ('seat', 'room')),
	CONSTRAINT "refund_tiers_hours" CHECK ("refund_tiers"."min_hours_before" >= 0),
	CONSTRAINT "refund_tiers_percent" CHECK ("refund_tiers"."refund_percent" BETWEEN 0 AND 100)
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"release_after_min" integer NOT NULL,
	"restore_window_min" integer NOT NULL,
	"pay_hold_min" integer NOT NULL,
	"extra_page_price" numeric(10, 2) NOT NULL,
	"extra_room_hour_price" numeric(10, 2) NOT NULL,
	"suspension_days" integer DEFAULT 7 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "settings_single_row" CHECK ("settings"."id"),
	CONSTRAINT "settings_values_valid" CHECK ("settings"."release_after_min" > 0 AND "settings"."restore_window_min" >= 0 AND "settings"."pay_hold_min" > 0
          AND "settings"."extra_page_price" >= 0 AND "settings"."extra_room_hour_price" >= 0 AND "settings"."suspension_days" > 0)
);
--> statement-breakpoint
CREATE TABLE "spaces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "space_kind" NOT NULL,
	"name" text NOT NULL,
	"capacity" integer DEFAULT 1 NOT NULL,
	"slot_minutes" integer,
	"min_minutes" integer,
	"max_minutes" integer,
	"daily_cap_minutes" integer,
	"hourly_price" numeric(10, 2),
	"status" "record_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "spaces_name_unique" UNIQUE("name"),
	CONSTRAINT "spaces_id_kind_key" UNIQUE("id","kind"),
	CONSTRAINT "spaces_capacity_positive" CHECK ("spaces"."capacity" > 0),
	CONSTRAINT "spaces_room_rules" CHECK (("spaces"."kind" = 'room'
            AND num_nonnulls("spaces"."slot_minutes", "spaces"."min_minutes", "spaces"."max_minutes", "spaces"."daily_cap_minutes", "spaces"."hourly_price") = 5
            AND "spaces"."slot_minutes" IN (30, 60)
            AND "spaces"."min_minutes" >= "spaces"."slot_minutes"
            AND "spaces"."max_minutes" >= "spaces"."min_minutes"
            AND "spaces"."daily_cap_minutes" >= "spaces"."min_minutes"
            AND "spaces"."hourly_price" >= 0)
       OR ("spaces"."kind" <> 'room'
            AND num_nonnulls("spaces"."slot_minutes", "spaces"."min_minutes", "spaces"."max_minutes", "spaces"."daily_cap_minutes", "spaces"."hourly_price") = 0))
);
--> statement-breakpoint
CREATE TABLE "booking_attendees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"user_id" text,
	"invite_token_hash" text,
	"method" "attendee_method" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_attendees_inviteTokenHash_unique" UNIQUE("invite_token_hash"),
	CONSTRAINT "booking_attendees_booking_user_key" UNIQUE("booking_id","user_id"),
	CONSTRAINT "booking_attendees_identity" CHECK ("booking_attendees"."user_id" IS NOT NULL OR "booking_attendees"."invite_token_hash" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "bookings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "space_kind" NOT NULL,
	"space_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"subscription_id" uuid,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"attendees" integer,
	"status" "booking_status" DEFAULT 'pending_payment' NOT NULL,
	"payment_method" "booking_payment_method" NOT NULL,
	"source" "booking_source" DEFAULT 'online' NOT NULL,
	"pay_by" timestamp with time zone,
	"released_at" timestamp with time zone,
	"changed_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bookings_kind" CHECK ("bookings"."kind" IN ('seat', 'room')),
	CONSTRAINT "bookings_period" CHECK ("bookings"."ends_at" > "bookings"."starts_at"),
	CONSTRAINT "bookings_attendees" CHECK (("bookings"."kind" = 'room' AND "bookings"."attendees" IS NOT NULL AND "bookings"."attendees" > 0) OR ("bookings"."kind" = 'seat' AND "bookings"."attendees" IS NULL)),
	CONSTRAINT "bookings_included_needs_subscription" CHECK ("bookings"."payment_method" <> 'included' OR "bookings"."subscription_id" IS NOT NULL),
	CONSTRAINT "bookings_released_at" CHECK (("bookings"."status" = 'released') = ("bookings"."released_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "payment_kind" DEFAULT 'charge' NOT NULL,
	"user_id" text NOT NULL,
	"booking_id" uuid,
	"subscription_id" uuid,
	"amount" numeric(10, 2) NOT NULL,
	"method" "payment_method" NOT NULL,
	"status" "payment_status" DEFAULT 'pending' NOT NULL,
	"dpay_session_id" text,
	"amount_charged" numeric(10, 2),
	"receipt_no" bigint,
	"staff_id" text,
	"shift_id" uuid,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_dpaySessionId_unique" UNIQUE("dpay_session_id"),
	CONSTRAINT "payments_receiptNo_unique" UNIQUE("receipt_no"),
	CONSTRAINT "payments_amount_positive" CHECK ("payments"."amount" > 0),
	CONSTRAINT "payments_one_target" CHECK (num_nonnulls("payments"."booking_id", "payments"."subscription_id") = 1),
	CONSTRAINT "payments_dpay_charge_has_session" CHECK (NOT ("payments"."method" = 'dpay' AND "payments"."kind" = 'charge') OR "payments"."dpay_session_id" IS NOT NULL),
	CONSTRAINT "payments_cash_charge_complete" CHECK (NOT ("payments"."method" = 'cash' AND "payments"."kind" = 'charge')
          OR ("payments"."staff_id" IS NOT NULL AND "payments"."shift_id" IS NOT NULL AND "payments"."receipt_no" IS NOT NULL)),
	CONSTRAINT "payments_refund_by_staff" CHECK ("payments"."kind" <> 'refund' OR "payments"."staff_id" IS NOT NULL),
	CONSTRAINT "payments_paid_at" CHECK ("payments"."status" NOT IN ('paid', 'refunded') OR "payments"."paid_at" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "shifts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"staff_id" text NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"expected_cash" numeric(10, 2),
	"counted_cash" numeric(10, 2),
	CONSTRAINT "shifts_close" CHECK ("shifts"."closed_at" IS NULL OR ("shifts"."closed_at" > "shifts"."opened_at" AND "shifts"."counted_cash" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"plan_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"status" "subscription_status" DEFAULT 'pending_payment' NOT NULL,
	"price_paid" numeric(10, 2) NOT NULL,
	"print_pages_quota" integer NOT NULL,
	"room_minutes_quota" integer NOT NULL,
	"desk_space_id" uuid,
	"desk_kind" "space_kind" DEFAULT 'desk' NOT NULL,
	"locker_id" uuid,
	"contract_version_id" uuid,
	"contract_accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscriptions_desk_kind" CHECK ("subscriptions"."desk_kind" = 'desk'),
	CONSTRAINT "subscriptions_period" CHECK ("subscriptions"."ends_at" > "subscriptions"."starts_at"),
	CONSTRAINT "subscriptions_price" CHECK ("subscriptions"."price_paid" >= 0),
	CONSTRAINT "subscriptions_contract" CHECK (("subscriptions"."contract_version_id" IS NULL) = ("subscriptions"."contract_accepted_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "usage_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subscription_id" uuid NOT NULL,
	"kind" "usage_kind" NOT NULL,
	"quantity" integer NOT NULL,
	"booking_id" uuid,
	"payment_id" uuid,
	"entered_by" text,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_entries_quantity" CHECK ("usage_entries"."quantity" > 0),
	CONSTRAINT "usage_entries_source" CHECK (("usage_entries"."kind" = 'room_minutes' AND "usage_entries"."booking_id" IS NOT NULL)
          OR ("usage_entries"."kind" = 'print_pages' AND "usage_entries"."entered_by" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "access_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_event_id" uuid,
	"checkin_point_id" uuid,
	"attendance_device_id" uuid,
	"qr_step" bigint,
	"user_id" text,
	"direction" "access_direction" NOT NULL,
	"result" "access_result" NOT NULL,
	"deny_reason" text,
	"staff_id" text,
	"manual_reason" text,
	"occurred_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "access_events_clientEventId_unique" UNIQUE("client_event_id"),
	CONSTRAINT "access_events_device_qr_step_key" UNIQUE("attendance_device_id","qr_step"),
	CONSTRAINT "access_events_denied_reason" CHECK ("access_events"."result" = 'granted' OR "access_events"."deny_reason" IS NOT NULL),
	CONSTRAINT "access_events_manual_reason" CHECK ("access_events"."staff_id" IS NULL OR "access_events"."manual_reason" IS NOT NULL),
	CONSTRAINT "access_events_granted_has_user" CHECK ("access_events"."result" = 'denied' OR "access_events"."user_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "attendance_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"passkey_credential_id" text NOT NULL,
	"passkey_public_key" "bytea" NOT NULL,
	"passkey_sign_count" bigint DEFAULT 0 NOT NULL,
	"qr_secret_enc" "bytea" NOT NULL,
	"activated_by" text NOT NULL,
	"activated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "attendance_devices_passkeyCredentialId_unique" UNIQUE("passkey_credential_id")
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"actor_id" text,
	"entity" text NOT NULL,
	"entity_id" text NOT NULL,
	"action" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "audit_log_action" CHECK ("audit_log"."action" IN ('create', 'update', 'delete', 'view_national_id', 'manual_checkin'))
);
--> statement-breakpoint
CREATE TABLE "checkin_points" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"tag_uid" text NOT NULL,
	"sun_key_enc" "bytea",
	"last_sun_counter" bigint DEFAULT 0 NOT NULL,
	"status" "record_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "checkin_points_tagUid_unique" UNIQUE("tag_uid")
);
--> statement-breakpoint
CREATE TABLE "sharing_strikes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"level" "strike_level" NOT NULL,
	"access_event_id" uuid,
	"note" text,
	"created_by" text,
	"confirmed_by" text,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sharing_strikes_confirmed" CHECK (("sharing_strikes"."confirmed_by" IS NULL) = ("sharing_strikes"."confirmed_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "visits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"booking_id" uuid,
	"subscription_id" uuid,
	"checkin_event_id" uuid,
	"checkout_event_id" uuid,
	"checkin_at" timestamp with time zone NOT NULL,
	"checkout_at" timestamp with time zone,
	"checkout_type" "checkout_type",
	"needs_review" boolean DEFAULT false NOT NULL,
	CONSTRAINT "visits_checkout_after_checkin" CHECK ("visits"."checkout_at" IS NULL OR "visits"."checkout_at" >= "visits"."checkin_at"),
	CONSTRAINT "visits_checkout_type" CHECK (("visits"."checkout_at" IS NULL) = ("visits"."checkout_type" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_attendees" ADD CONSTRAINT "booking_attendees_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_attendees" ADD CONSTRAINT "booking_attendees_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_subscription_id_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_changed_by_user_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_space_fk" FOREIGN KEY ("space_id","kind") REFERENCES "public"."spaces"("id","kind") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_subscription_id_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_staff_id_user_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_staff_id_user_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_locker_id_lockers_id_fk" FOREIGN KEY ("locker_id") REFERENCES "public"."lockers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_contract_version_id_contract_versions_id_fk" FOREIGN KEY ("contract_version_id") REFERENCES "public"."contract_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_desk_fk" FOREIGN KEY ("desk_space_id","desk_kind") REFERENCES "public"."spaces"("id","kind") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_entries" ADD CONSTRAINT "usage_entries_subscription_id_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_entries" ADD CONSTRAINT "usage_entries_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_entries" ADD CONSTRAINT "usage_entries_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_entries" ADD CONSTRAINT "usage_entries_entered_by_user_id_fk" FOREIGN KEY ("entered_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_checkin_point_id_checkin_points_id_fk" FOREIGN KEY ("checkin_point_id") REFERENCES "public"."checkin_points"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_attendance_device_id_attendance_devices_id_fk" FOREIGN KEY ("attendance_device_id") REFERENCES "public"."attendance_devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access_events" ADD CONSTRAINT "access_events_staff_id_user_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_devices" ADD CONSTRAINT "attendance_devices_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_devices" ADD CONSTRAINT "attendance_devices_activated_by_user_id_fk" FOREIGN KEY ("activated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sharing_strikes" ADD CONSTRAINT "sharing_strikes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sharing_strikes" ADD CONSTRAINT "sharing_strikes_access_event_id_access_events_id_fk" FOREIGN KEY ("access_event_id") REFERENCES "public"."access_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sharing_strikes" ADD CONSTRAINT "sharing_strikes_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sharing_strikes" ADD CONSTRAINT "sharing_strikes_confirmed_by_user_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_subscription_id_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_checkin_event_id_access_events_id_fk" FOREIGN KEY ("checkin_event_id") REFERENCES "public"."access_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_checkout_event_id_access_events_id_fk" FOREIGN KEY ("checkout_event_id") REFERENCES "public"."access_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bookings_user_idx" ON "bookings" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "bookings_starts_at_idx" ON "bookings" USING btree ("starts_at");--> statement-breakpoint
CREATE INDEX "payments_booking_idx" ON "payments" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "payments_subscription_idx" ON "payments" USING btree ("subscription_id");--> statement-breakpoint
CREATE INDEX "payments_shift_idx" ON "payments" USING btree ("shift_id");--> statement-breakpoint
CREATE UNIQUE INDEX "shifts_one_open_per_staff" ON "shifts" USING btree ("staff_id") WHERE "shifts"."closed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "subscriptions_user_idx" ON "subscriptions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "usage_entries_subscription_idx" ON "usage_entries" USING btree ("subscription_id");--> statement-breakpoint
CREATE INDEX "access_events_user_idx" ON "access_events" USING btree ("user_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "attendance_devices_one_active_per_user" ON "attendance_devices" USING btree ("user_id") WHERE "attendance_devices"."revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "audit_log_entity_idx" ON "audit_log" USING btree ("entity","entity_id");--> statement-breakpoint
CREATE INDEX "sharing_strikes_user_idx" ON "sharing_strikes" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "visits_one_open_per_user" ON "visits" USING btree ("user_id") WHERE "visits"."checkout_at" IS NULL;--> statement-breakpoint
CREATE INDEX "visits_checkin_at_idx" ON "visits" USING btree ("checkin_at");