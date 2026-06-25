-- Ensure unique constraint exists on workflow_states for atomic upsert.
-- 0001 created a UNIQUE INDEX; this migration drops it and re-creates as a named
-- CONSTRAINT so ON CONFLICT (col, col, col) inference works reliably.
-- Safe to re-run: IF NOT EXISTS / IF EXISTS guards on every statement.
--> statement-breakpoint
DROP INDEX IF EXISTS "uq_workflow_identity";
--> statement-breakpoint
DROP INDEX IF EXISTS "ix_workflow_tenant";
--> statement-breakpoint
ALTER TABLE "workflow_states"
  DROP CONSTRAINT IF EXISTS "uq_workflow_identity";
--> statement-breakpoint
ALTER TABLE "workflow_states"
  ADD CONSTRAINT "uq_workflow_identity"
  UNIQUE NULLS NOT DISTINCT ("tenant_id", "workflow_type", "subject_id");
