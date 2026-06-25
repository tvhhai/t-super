CREATE EXTENSION IF NOT EXISTS vector;
--> statement-breakpoint
CREATE TYPE "public"."memory_status" AS ENUM('draft', 'active', 'superseded', 'expired', 'deleted', 'needs_review');--> statement-breakpoint
CREATE TYPE "public"."memory_type" AS ENUM('knowledge', 'workflow', 'interaction', 'decision', 'entity');--> statement-breakpoint
CREATE TYPE "public"."sensitivity" AS ENUM('public', 'internal', 'confidential', 'restricted');--> statement-breakpoint
CREATE TYPE "public"."source_type" AS ENUM('document', 'chat', 'workflow', 'api', 'tool', 'manual');--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "audit_log_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tenant_id" text NOT NULL,
	"actor_id" text,
	"action" text NOT NULL,
	"memory_id" uuid,
	"detail" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "memories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text NOT NULL,
	"scope_org_id" text,
	"scope_team_id" text,
	"scope_project_id" text,
	"scope_workflow_id" text,
	"scope_user_id" text,
	"type" "memory_type" NOT NULL,
	"title" text,
	"content" text NOT NULL,
	"structured" jsonb,
	"metadata" jsonb,
	"source_type" "source_type" NOT NULL,
	"source_id" text,
	"source_uri" text,
	"created_by" text,
	"visibility" text DEFAULT 'team' NOT NULL,
	"allowed_roles" text[],
	"allowed_users" text[],
	"sensitivity" "sensitivity" DEFAULT 'internal' NOT NULL,
	"sensitivity_rank" smallint GENERATED ALWAYS AS ((CASE sensitivity WHEN 'public' THEN 0 WHEN 'internal' THEN 1 WHEN 'confidential' THEN 2 WHEN 'restricted' THEN 3 END)) STORED,
	"status" "memory_status" DEFAULT 'active' NOT NULL,
	"confidence" real,
	"importance" real,
	"expires_at" timestamp with time zone,
	"supersedes" uuid[],
	"conflicts_with" uuid[],
	"content_hash" text NOT NULL,
	"structured_key" text,
	"embedding" vector(1536),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workflow_states" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text NOT NULL,
	"workflow_type" text NOT NULL,
	"subject_id" text,
	"current_step" text NOT NULL,
	"completed_steps" text[] DEFAULT '{}' NOT NULL,
	"pending_actions" text[] DEFAULT '{}' NOT NULL,
	"blockers" text[] DEFAULT '{}' NOT NULL,
	"related_memory_ids" uuid[] DEFAULT '{}' NOT NULL,
	"state" jsonb DEFAULT '{}' NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "ix_audit_tenant_time" ON "audit_log" USING btree ("tenant_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ix_audit_memory" ON "audit_log" USING btree ("memory_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_memories_dedup" ON "memories" USING btree ("tenant_id","content_hash") WHERE status <> 'deleted';--> statement-breakpoint
CREATE INDEX "ix_memories_structured_key" ON "memories" USING btree ("tenant_id","scope_project_id","structured_key") WHERE structured_key IS NOT NULL AND status = 'active';--> statement-breakpoint
CREATE INDEX "ix_memories_scope" ON "memories" USING btree ("tenant_id","scope_org_id","scope_team_id","scope_project_id");--> statement-breakpoint
CREATE INDEX "ix_memories_sensitivity" ON "memories" USING btree ("tenant_id","sensitivity_rank");--> statement-breakpoint
CREATE INDEX "ix_workflow_tenant" ON "workflow_states" USING btree ("tenant_id","workflow_type","subject_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ix_memories_embedding
  ON memories USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ix_memories_fts
  ON memories USING gin (to_tsvector('simple', coalesce(title,'') || ' ' || content));