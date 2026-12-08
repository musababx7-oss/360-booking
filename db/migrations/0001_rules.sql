-- Rules Drizzle cannot express in the schema files: no-overlap constraints, never-delete
-- tables, the cash rule and the audit trail. See docs/design.md section 3.

CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint

-- Two people can never hold the same seat or room at the same time.
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_no_overlap"
  EXCLUDE USING gist ("space_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&)
  WHERE ("status" IN ('pending_payment', 'confirmed', 'checked_in'));
--> statement-breakpoint

-- One holder per fixed desk and per locker at a time.
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_desk_no_overlap"
  EXCLUDE USING gist ("desk_space_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&)
  WHERE ("desk_space_id" IS NOT NULL AND "status" IN ('pending_payment', 'active', 'frozen'));
--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_locker_no_overlap"
  EXCLUDE USING gist ("locker_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&)
  WHERE ("locker_id" IS NOT NULL AND "status" IN ('pending_payment', 'active', 'frozen'));
--> statement-breakpoint

-- Bookings, payments, subscriptions, visits and access events are never deleted.
CREATE FUNCTION forbid_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'rows in % are never deleted; change the status instead', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END $$;
--> statement-breakpoint
CREATE TRIGGER bookings_no_delete BEFORE DELETE ON "bookings" FOR EACH ROW EXECUTE FUNCTION forbid_delete();
--> statement-breakpoint
CREATE TRIGGER payments_no_delete BEFORE DELETE ON "payments" FOR EACH ROW EXECUTE FUNCTION forbid_delete();
--> statement-breakpoint
CREATE TRIGGER subscriptions_no_delete BEFORE DELETE ON "subscriptions" FOR EACH ROW EXECUTE FUNCTION forbid_delete();
--> statement-breakpoint
CREATE TRIGGER visits_no_delete BEFORE DELETE ON "visits" FOR EACH ROW EXECUTE FUNCTION forbid_delete();
--> statement-breakpoint
CREATE TRIGGER access_events_no_delete BEFORE DELETE ON "access_events" FOR EACH ROW EXECUTE FUNCTION forbid_delete();
--> statement-breakpoint

-- The audit log is append-only.
CREATE FUNCTION audit_log_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only' USING ERRCODE = 'restrict_violation';
END $$;
--> statement-breakpoint
CREATE TRIGGER audit_log_no_update_delete BEFORE UPDATE OR DELETE ON "audit_log"
  FOR EACH ROW EXECUTE FUNCTION audit_log_append_only();
--> statement-breakpoint
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON "audit_log"
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_append_only();
--> statement-breakpoint

-- Cash is recorded only by staff with an open shift, and for a booking only if its owner chose cash.
CREATE FUNCTION payments_check_cash() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  b_method booking_payment_method;
  staff_role user_role;
  s_staff text;
  s_closed timestamptz;
BEGIN
  IF NEW.staff_id IS NOT NULL THEN
    SELECT role INTO staff_role FROM "user" WHERE id = NEW.staff_id;
    IF staff_role NOT IN ('reception', 'manager') THEN
      RAISE EXCEPTION 'staff_id must be a reception or manager account' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW.method = 'cash' AND NEW.kind = 'charge' THEN
    IF NEW.booking_id IS NOT NULL THEN
      SELECT payment_method INTO b_method FROM bookings WHERE id = NEW.booking_id;
      IF b_method IS DISTINCT FROM 'cash' THEN
        RAISE EXCEPTION 'cash can be recorded only for a booking whose payment method is cash'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;

    SELECT staff_id, closed_at INTO s_staff, s_closed FROM shifts WHERE id = NEW.shift_id;
    IF s_staff IS DISTINCT FROM NEW.staff_id OR s_closed IS NOT NULL THEN
      RAISE EXCEPTION 'cash needs an open shift belonging to the same staff member'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER payments_cash_rule
  BEFORE INSERT OR UPDATE OF method, kind, booking_id, staff_id, shift_id ON "payments"
  FOR EACH ROW EXECUTE FUNCTION payments_check_cash();
--> statement-breakpoint

-- Audit trail for what the manager configures and for money and bookings.
-- The API sets the acting user per transaction: SELECT set_config('app.actor_id', $1, true).
CREATE FUNCTION audit_row() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_row jsonb := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) - 'national_id_enc' END;
  new_row jsonb := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) - 'national_id_enc' END;
  r jsonb := COALESCE(new_row, old_row);
BEGIN
  IF TG_OP = 'UPDATE' AND old_row - 'updated_at' = new_row - 'updated_at' THEN
    RETURN NEW;
  END IF;
  INSERT INTO audit_log (actor_id, entity, entity_id, action, before, after)
  VALUES (
    NULLIF(current_setting('app.actor_id', true), ''),
    TG_TABLE_NAME,
    COALESCE(r->>'id', r->>'weekday', r->>'day'),
    lower(CASE TG_OP WHEN 'INSERT' THEN 'create' ELSE TG_OP END),
    old_row,
    new_row
  );
  RETURN COALESCE(NEW, OLD);
END $$;
--> statement-breakpoint
CREATE TRIGGER plans_audit AFTER INSERT OR UPDATE OR DELETE ON "plans" FOR EACH ROW EXECUTE FUNCTION audit_row();
--> statement-breakpoint
CREATE TRIGGER spaces_audit AFTER INSERT OR UPDATE OR DELETE ON "spaces" FOR EACH ROW EXECUTE FUNCTION audit_row();
--> statement-breakpoint
CREATE TRIGGER lockers_audit AFTER INSERT OR UPDATE OR DELETE ON "lockers" FOR EACH ROW EXECUTE FUNCTION audit_row();
--> statement-breakpoint
CREATE TRIGGER settings_audit AFTER INSERT OR UPDATE OR DELETE ON "settings" FOR EACH ROW EXECUTE FUNCTION audit_row();
--> statement-breakpoint
CREATE TRIGGER opening_hours_audit AFTER INSERT OR UPDATE OR DELETE ON "opening_hours" FOR EACH ROW EXECUTE FUNCTION audit_row();
--> statement-breakpoint
CREATE TRIGGER holidays_audit AFTER INSERT OR UPDATE OR DELETE ON "holidays" FOR EACH ROW EXECUTE FUNCTION audit_row();
--> statement-breakpoint
CREATE TRIGGER refund_tiers_audit AFTER INSERT OR UPDATE OR DELETE ON "refund_tiers" FOR EACH ROW EXECUTE FUNCTION audit_row();
--> statement-breakpoint
CREATE TRIGGER contract_versions_audit AFTER INSERT OR UPDATE OR DELETE ON "contract_versions" FOR EACH ROW EXECUTE FUNCTION audit_row();
--> statement-breakpoint
CREATE TRIGGER subscriptions_audit AFTER INSERT OR UPDATE ON "subscriptions" FOR EACH ROW EXECUTE FUNCTION audit_row();
--> statement-breakpoint
CREATE TRIGGER bookings_audit AFTER INSERT OR UPDATE ON "bookings" FOR EACH ROW EXECUTE FUNCTION audit_row();
--> statement-breakpoint
CREATE TRIGGER payments_audit AFTER INSERT OR UPDATE ON "payments" FOR EACH ROW EXECUTE FUNCTION audit_row();
--> statement-breakpoint
CREATE TRIGGER user_role_audit AFTER UPDATE OF role, status, suspended_until ON "user" FOR EACH ROW EXECUTE FUNCTION audit_row();
