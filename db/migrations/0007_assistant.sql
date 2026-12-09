-- The Claude assistant: per-area switches and daily limits (manager-owned, defaults here), usage counts and the action log.
CREATE TABLE "assistant_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"method" text NOT NULL,
	"path" text NOT NULL,
	"status" integer NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assistant_usage" (
	"user_id" text NOT NULL,
	"day" date NOT NULL,
	"messages" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "assistant_usage_user_id_day_pk" PRIMARY KEY("user_id","day")
);
--> statement-breakpoint
ALTER TABLE "settings" DROP CONSTRAINT "settings_values_valid";--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "assistant_members" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "assistant_reception" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "assistant_manager" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "assistant_daily_member" integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "assistant_daily_staff" integer DEFAULT 200 NOT NULL;--> statement-breakpoint
ALTER TABLE "assistant_actions" ADD CONSTRAINT "assistant_actions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_usage" ADD CONSTRAINT "assistant_usage_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assistant_actions_user_idx" ON "assistant_actions" USING btree ("user_id","at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_values_valid" CHECK ("settings"."release_after_min" > 0 AND "settings"."restore_window_min" >= 0 AND "settings"."pay_hold_min" > 0
          AND "settings"."extra_page_price" >= 0 AND "settings"."extra_room_hour_price" >= 0 AND "settings"."suspension_days" > 0
          AND "settings"."pass_unlock_min" > 0 AND "settings"."assistant_daily_member" >= 0 AND "settings"."assistant_daily_staff" >= 0 AND "settings"."checkin_early_min" >= 0 AND "settings"."sub_pay_hold_min" > 0 AND "settings"."min_visit_seconds" > 0
          AND ("settings"."offline_max_age_min" IS NULL OR "settings"."offline_max_age_min" > 0)
          AND ("settings"."strike_expiry_days" IS NULL OR "settings"."strike_expiry_days" > 0));--> statement-breakpoint
-- Actions done through the assistant are kept as they happened.
CREATE FUNCTION assistant_actions_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'assistant_actions is append-only' USING ERRCODE = 'restrict_violation';
END $$;
--> statement-breakpoint
CREATE TRIGGER assistant_actions_no_update_delete BEFORE UPDATE OR DELETE ON "assistant_actions" FOR EACH ROW EXECUTE FUNCTION assistant_actions_append_only();
