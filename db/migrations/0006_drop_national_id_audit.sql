-- 'view_national_id' is no longer a valid audit action: no national ID is kept (user's decision, 2026-12-09).
-- NOT VALID: the log is append-only, so old rows are neither rewritten nor re-checked; only new rows must match.
ALTER TABLE "audit_log" DROP CONSTRAINT "audit_log_action";--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_action" CHECK ("audit_log"."action" IN ('create', 'update', 'delete', 'manual_checkin')) NOT VALID;
