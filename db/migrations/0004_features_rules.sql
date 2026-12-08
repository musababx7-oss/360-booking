-- Hand-written rules for the features migration (0003). See docs/features-api.md.

-- Credit, extensions, strikes and attendance phones are never deleted.
CREATE TRIGGER booking_extensions_no_delete BEFORE DELETE ON "booking_extensions" FOR EACH ROW EXECUTE FUNCTION forbid_delete();
--> statement-breakpoint
CREATE TRIGGER sharing_strikes_no_delete BEFORE DELETE ON "sharing_strikes" FOR EACH ROW EXECUTE FUNCTION forbid_delete();
--> statement-breakpoint
CREATE TRIGGER attendance_devices_no_delete BEFORE DELETE ON "attendance_devices" FOR EACH ROW EXECUTE FUNCTION forbid_delete();
--> statement-breakpoint

-- The credit ledger is append-only: a correction is a new entry.
CREATE FUNCTION append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END $$;
--> statement-breakpoint
CREATE TRIGGER credit_entries_append_only BEFORE UPDATE OR DELETE ON "credit_entries"
  FOR EACH ROW EXECUTE FUNCTION append_only();
--> statement-breakpoint
CREATE TRIGGER credit_entries_no_truncate BEFORE TRUNCATE ON "credit_entries"
  FOR EACH STATEMENT EXECUTE FUNCTION append_only();
--> statement-breakpoint

-- A credit balance never goes below zero. The per-person lock makes two spends at once wait for each other.
CREATE FUNCTION credit_balance_not_negative() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  balance numeric;
BEGIN
  IF NEW.amount < 0 THEN
    PERFORM pg_advisory_xact_lock(hashtext('credit:' || NEW.user_id));
    SELECT coalesce(sum(amount), 0) INTO balance FROM credit_entries WHERE user_id = NEW.user_id;
    IF balance + NEW.amount < 0 THEN
      RAISE EXCEPTION 'the credit balance cannot go below zero' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER credit_entries_balance BEFORE INSERT ON "credit_entries"
  FOR EACH ROW EXECUTE FUNCTION credit_balance_not_negative();
--> statement-breakpoint

-- Extensions change money, so they are audited like bookings.
CREATE TRIGGER booking_extensions_audit AFTER INSERT OR UPDATE ON "booking_extensions" FOR EACH ROW EXECUTE FUNCTION audit_row();
