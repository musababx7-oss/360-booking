ALTER TABLE "spaces" DROP CONSTRAINT "spaces_room_rules";--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "price" numeric(10, 2);--> statement-breakpoint
-- Existing rows get the price they had before (room price × length); included bookings cost 0.
UPDATE "bookings" b SET "price" = CASE WHEN b."payment_method" = 'included' THEN 0
  ELSE round(sp."hourly_price" * extract(epoch from (b."ends_at" - b."starts_at")) / 3600, 2) END
  FROM "spaces" sp WHERE sp."id" = b."space_id";--> statement-breakpoint
UPDATE "bookings" SET "price" = 0 WHERE "price" IS NULL;--> statement-breakpoint
ALTER TABLE "bookings" ALTER COLUMN "price" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "cancel_reason" text;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "pay_by" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "usage_entries" ADD COLUMN "reversed_at" timestamp with time zone;--> statement-breakpoint
-- Existing unpaid subscriptions get a pay-by time from now; only the newest one per person stays unpaid.
UPDATE "subscriptions" SET "pay_by" = now() + make_interval(mins => coalesce((SELECT "pay_hold_min" FROM "settings" LIMIT 1), 15))
  WHERE "status" = 'pending_payment';--> statement-breakpoint
UPDATE "subscriptions" s SET "status" = 'cancelled' WHERE s."status" = 'pending_payment' AND EXISTS (
  SELECT 1 FROM "subscriptions" n WHERE n."user_id" = s."user_id" AND n."status" = 'pending_payment' AND n."created_at" > s."created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "subscriptions_one_pending_per_user" ON "subscriptions" USING btree ("user_id") WHERE "subscriptions"."status" = 'pending_payment';--> statement-breakpoint
ALTER TABLE "spaces" ADD CONSTRAINT "spaces_room_rules" CHECK (("spaces"."kind" = 'room'
            AND num_nonnulls("spaces"."slot_minutes", "spaces"."min_minutes", "spaces"."max_minutes", "spaces"."daily_cap_minutes", "spaces"."hourly_price") = 5
            AND "spaces"."slot_minutes" IN (30, 60)
            AND "spaces"."min_minutes" >= "spaces"."slot_minutes"
            AND "spaces"."min_minutes" % "spaces"."slot_minutes" = 0
            AND "spaces"."max_minutes" % "spaces"."slot_minutes" = 0
            AND "spaces"."max_minutes" >= "spaces"."min_minutes"
            AND "spaces"."daily_cap_minutes" >= "spaces"."min_minutes"
            AND "spaces"."hourly_price" >= 0)
       OR ("spaces"."kind" <> 'room'
            AND num_nonnulls("spaces"."slot_minutes", "spaces"."min_minutes", "spaces"."max_minutes", "spaces"."daily_cap_minutes", "spaces"."hourly_price") = 0));--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_price" CHECK ("bookings"."price" >= 0 AND ("bookings"."payment_method" <> 'included' OR "bookings"."price" = 0));--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_pending_pay_by" CHECK ("subscriptions"."status" <> 'pending_payment' OR "subscriptions"."pay_by" IS NOT NULL);--> statement-breakpoint

-- Hand-written rules (code review fixes). The lines above are generated from the schema.
-- One seat per person at a time, even when two requests arrive together.
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_one_seat_per_user"
  EXCLUDE USING gist ("user_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&)
  WHERE ("kind" = 'seat' AND "status" IN ('pending_payment', 'confirmed', 'checked_in'));
--> statement-breakpoint

-- Room minutes are given back by setting reversed_at, never by deleting the entry.
CREATE TRIGGER usage_entries_no_delete BEFORE DELETE ON "usage_entries" FOR EACH ROW EXECUTE FUNCTION forbid_delete();
