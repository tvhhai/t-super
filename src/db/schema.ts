import {
	pgTable,
	pgEnum,
	uuid,
	text,
	jsonb,
	timestamp,
	smallint,
	real,
	bigint,
	index,
	uniqueIndex,
	customType,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const memoryType = pgEnum("memory_type", [
	"knowledge",
	"workflow",
	"interaction",
	"decision",
	"entity",
]);
// `needs_review` is retained for backward-compat with historical rows but is no longer
// written — review state now lives in the separate `review_state` enum below so a memory
// can be `active` (lifecycle) and under review (governance) at the same time.
export const memoryStatus = pgEnum("memory_status", [
	"draft",
	"active",
	"superseded",
	"expired",
	"deleted",
	"needs_review",
	"archived",
]);
export const reviewState = pgEnum("review_state", [
	"none",
	"disputed",
	"needs_review",
]);
export const sensitivity = pgEnum("sensitivity", [
	"public",
	"internal",
	"confidential",
	"restricted",
]);
export const sourceType = pgEnum("source_type", [
	"document",
	"chat",
	"workflow",
	"api",
	"tool",
	"manual",
]);

const vector1536 = customType<{ data: number[]; driverData: string }>({
	dataType: () => "vector(1536)",
	toDriver: (v) => `[${v.join(",")}]`,
});

export const memories = pgTable(
	"memories",
	{
		id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
		tenantId: text("tenant_id").notNull(),

		scopeOrgId: text("scope_org_id"),
		scopeTeamId: text("scope_team_id"),
		scopeProjectId: text("scope_project_id"),
		scopeWorkflowId: text("scope_workflow_id"),
		scopeUserId: text("scope_user_id"),

		type: memoryType("type").notNull(),
		title: text("title"),
		content: text("content").notNull(),
		structured: jsonb("structured"),
		metadata: jsonb("metadata"),

		sourceType: sourceType("source_type").notNull(),
		sourceId: text("source_id"),
		sourceUri: text("source_uri"),
		createdBy: text("created_by"),

		visibility: text("visibility").notNull().default("team"),
		allowedRoles: text("allowed_roles").array(),
		allowedUsers: text("allowed_users").array(),
		sensitivity: sensitivity("sensitivity").notNull().default("internal"),
		sensitivityRank: smallint("sensitivity_rank").generatedAlwaysAs(
			sql`(CASE sensitivity WHEN 'public' THEN 0 WHEN 'internal' THEN 1 WHEN 'confidential' THEN 2 WHEN 'restricted' THEN 3 END)`,
		),

		status: memoryStatus("status").notNull().default("active"),
		reviewState: reviewState("review_state").notNull().default("none"),
		confidence: real("confidence"),
		importance: real("importance"),
		expiresAt: timestamp("expires_at", { withTimezone: true }),
		supersedes: uuid("supersedes").array(),
		conflictsWith: uuid("conflicts_with").array(),

		contentHash: text("content_hash").notNull(),
		structuredKey: text("structured_key"),

		embedding: vector1536("embedding"),
		embeddingStatus: text("embedding_status").notNull().default("ready"),
		createdAt: timestamp("created_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
	},
	(t) => [
		uniqueIndex("uq_memories_dedup")
			.on(t.tenantId, t.contentHash)
			.where(sql`status <> 'deleted'`),
		index("ix_memories_structured_key")
			.on(t.tenantId, t.scopeProjectId, t.structuredKey)
			.where(sql`structured_key IS NOT NULL AND status = 'active'`),
		index("ix_memories_scope").on(
			t.tenantId,
			t.scopeOrgId,
			t.scopeTeamId,
			t.scopeProjectId,
		),
		index("ix_memories_sensitivity").on(t.tenantId, t.sensitivityRank),
	],
);

export const workflowStates = pgTable(
	"workflow_states",
	{
		id: uuid("id").primaryKey().default(sql`gen_random_uuid()`),
		tenantId: text("tenant_id").notNull(),
		workflowType: text("workflow_type").notNull(),
		subjectId: text("subject_id"),
		currentStep: text("current_step").notNull(),
		completedSteps: text("completed_steps")
			.array()
			.notNull()
			.default(sql`'{}'`),
		pendingActions: text("pending_actions")
			.array()
			.notNull()
			.default(sql`'{}'`),
		blockers: text("blockers").array().notNull().default(sql`'{}'`),
		relatedMemoryIds: uuid("related_memory_ids")
			.array()
			.notNull()
			.default(sql`'{}'`),
		state: jsonb("state").notNull().default(sql`'{}'`),
		updatedBy: text("updated_by").notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
	},
	(t) => [
		index("ix_workflow_tenant").on(t.tenantId, t.workflowType, t.subjectId),
	],
);

// Governance trail — mutations and review decisions (remember, dispute, approve, reject,
// supersede, conflict_flag, update, revise, delete, archive). Long retention; provenance
// source of truth. Read events (recall/explain) go to access_log instead.
export const auditLog = pgTable(
	"audit_log",
	{
		id: bigint("id", { mode: "bigint" })
			.primaryKey()
			.generatedAlwaysAsIdentity(),
		tenantId: text("tenant_id").notNull(),
		actorId: text("actor_id"),
		action: text("action").notNull(),
		memoryId: uuid("memory_id"),
		detail: jsonb("detail"),
		createdAt: timestamp("created_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
	},
	(t) => [
		index("ix_audit_tenant_time").on(t.tenantId, t.createdAt.desc()),
		index("ix_audit_memory").on(t.memoryId),
	],
);

// Access trail — recall / explain reads. High volume, shorter retention, security monitoring.
// Raw query text and scope are stored as SHA-256 hashes (privacy-safe).
export const accessLog = pgTable(
	"access_log",
	{
		id: bigint("id", { mode: "bigint" })
			.primaryKey()
			.generatedAlwaysAsIdentity(),
		tenantId: text("tenant_id").notNull(),
		actorId: text("actor_id").notNull(),
		action: text("action").notNull(),
		queryHash: text("query_hash"),
		returnedIds: uuid("returned_ids").array(),
		scopeHash: text("scope_hash"),
		createdAt: timestamp("created_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
	},
	(t) => [index("ix_access_tenant_time").on(t.tenantId, t.createdAt.desc())],
);
