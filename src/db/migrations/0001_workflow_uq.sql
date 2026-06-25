-- Add unique constraint on workflow_states (tenant_id, workflow_type, subject_id) so that
-- updateWorkflowState can use INSERT ... ON CONFLICT DO UPDATE (upsert) instead of check-then-act.
-- NULLS NOT DISTINCT requires Postgres 15+ (Supabase uses 15+).
--> statement-breakpoint
DROP INDEX IF EXISTS "ix_workflow_tenant";
--> statement-breakpoint
CREATE UNIQUE INDEX "uq_workflow_identity"
  ON "workflow_states" ("tenant_id", "workflow_type", "subject_id") NULLS NOT DISTINCT;
