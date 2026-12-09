-- No national ID is kept, and face photos move to an append-only table the member adds to (user's decision, 2026-12-09).
CREATE TABLE "user_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_photos_key_unique" UNIQUE("key")
);
--> statement-breakpoint
ALTER TABLE "user" DROP CONSTRAINT "user_nationalIdHmac_unique";--> statement-breakpoint
ALTER TABLE "user" DROP CONSTRAINT "user_national_id_last4_digits";--> statement-breakpoint
ALTER TABLE "user_photos" ADD CONSTRAINT "user_photos_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_photos_user_newest" ON "user_photos" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
-- The photo already on file becomes the member's first photo.
INSERT INTO "user_photos" ("user_id", "key", "created_at") SELECT "id", "photo_key", now() FROM "user" WHERE "photo_key" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "user" DROP COLUMN "national_id_enc";--> statement-breakpoint
ALTER TABLE "user" DROP COLUMN "national_id_last4";--> statement-breakpoint
ALTER TABLE "user" DROP COLUMN "national_id_hmac";--> statement-breakpoint
ALTER TABLE "user" DROP COLUMN "photo_key";--> statement-breakpoint
-- A sent photo is never changed or removed; the member can only add another.
CREATE FUNCTION user_photos_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'photos are never changed or removed; add another instead' USING ERRCODE = 'restrict_violation';
END $$;
--> statement-breakpoint
CREATE TRIGGER user_photos_no_update_delete BEFORE UPDATE OR DELETE ON "user_photos" FOR EACH ROW EXECUTE FUNCTION user_photos_append_only();