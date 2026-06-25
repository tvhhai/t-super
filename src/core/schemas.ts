import { z } from "zod";

const SensitivitySchema = z.enum([
	"public",
	"internal",
	"confidential",
	"restricted",
]);
const MemoryTypeSchema = z.enum([
	"knowledge",
	"workflow",
	"interaction",
	"decision",
	"entity",
]);
const VisibilitySchema = z.enum(["private", "team", "organization", "custom"]);
const SourceTypeSchema = z.enum([
	"document",
	"chat",
	"workflow",
	"api",
	"tool",
	"manual",
]);

// Safe character set for IDs used in raw SQL array literals (textArrayLiteral).
// Allows alphanumeric, underscore, colon, at-sign, dot, plus, dash, forward-slash.
const SAFE_ID_RE = /^[a-zA-Z0-9_:@.+\-/]+$/;
const SafeIdSchema = z
	.string()
	.min(1)
	.max(256)
	.regex(SAFE_ID_RE, "Contains invalid characters");
const RoleSchema = z
	.string()
	.min(1)
	.max(64)
	.regex(SAFE_ID_RE, "Contains invalid characters");
// Tenant IDs are parameterized so no SQL risk, but still enforce reasonable bounds.
const TenantIdSchema = z.string().min(1).max(128);

export const ScopeSchema = z.object({
	orgId: SafeIdSchema.optional(),
	teamId: SafeIdSchema.optional(),
	projectId: SafeIdSchema.optional(),
	workflowId: SafeIdSchema.optional(),
	userId: SafeIdSchema.optional(),
});

export const ActorSchema = z.object({
	userId: SafeIdSchema,
	roles: z.array(RoleSchema).max(50).default([]),
	teamIds: z.array(SafeIdSchema).max(100).default([]),
	clearance: SensitivitySchema.default("internal"),
});

export const RememberBodySchema = z.object({
	tenantId: TenantIdSchema,
	type: MemoryTypeSchema,
	content: z.string().min(1).max(100_000),
	sensitivity: SensitivitySchema.default("internal"),
	sourceType: SourceTypeSchema,
	scope: ScopeSchema.default({}),
	title: z.string().max(500).optional(),
	structured: z
		.record(z.string(), z.unknown())
		.refine(
			(v) => Object.keys(v).length <= 200,
			"structured must have ≤ 200 keys",
		)
		.optional(),
	structuredKey: z.string().max(200).optional(),
	createdBy: z.string().optional(),
	visibility: VisibilitySchema.default("team"),
	actor: ActorSchema,
	confidence: z.number().min(0).max(1).optional(),
	importance: z.number().min(0).max(1).optional(),
	expiresAt: z.string().datetime().optional(),
});

export const RecallQuerySchema = z.object({
	tenantId: TenantIdSchema,
	query: z.string().min(1).max(2000),
	scope: ScopeSchema.optional(),
	types: z.array(MemoryTypeSchema).optional(),
	candidateK: z.coerce.number().int().min(1).max(200).optional(),
	topK: z.coerce.number().int().min(1).max(100).optional(),
	weightByConfidence: z.boolean().default(false),
	actor: ActorSchema,
});

export const EntityQuerySchema = z.object({
	tenantId: TenantIdSchema,
	structuredKey: z.string().min(1).max(200),
	limit: z.coerce.number().int().min(1).max(100).optional(),
	actor: ActorSchema,
});

export const DisputeBodySchema = z.object({
	tenantId: TenantIdSchema,
	reason: z.string().min(1).max(5000),
	actor: ActorSchema,
});

export const SummarizeSessionBodySchema = z.object({
	tenantId: TenantIdSchema,
	sessionMemoryIds: z.array(z.string().uuid()).min(1).max(500),
	workflowId: z.string().optional(),
	actor: ActorSchema,
});

export const UpdateWorkflowStateBodySchema = z.object({
	tenantId: TenantIdSchema,
	workflowType: z.string().min(1),
	subjectId: z.string().optional(),
	currentStep: z.string().min(1),
	completedSteps: z.array(z.string()).default([]),
	pendingActions: z.array(z.string()).default([]),
	blockers: z.array(z.string()).default([]),
	relatedMemoryIds: z.array(z.string().uuid()).default([]),
	state: z.record(z.string(), z.unknown()).default({}),
	actor: ActorSchema,
});

export const ReviewQuerySchema = z.object({
	tenantId: TenantIdSchema,
	limit: z.coerce.number().int().min(1).max(100).optional(),
	offset: z.coerce.number().int().min(0).optional(),
	actor: ActorSchema,
});

export const ApproveBodySchema = z.object({
	tenantId: TenantIdSchema,
	note: z.string().max(2000).optional(),
	actor: ActorSchema,
});

export const RejectBodySchema = z.object({
	tenantId: TenantIdSchema,
	reason: z.string().min(1).max(5000),
	actor: ActorSchema,
});

export const ProvenanceQuerySchema = z.object({
	tenantId: TenantIdSchema,
	actor: ActorSchema,
});

export const ExplainBodySchema = z.object({
	tenantId: TenantIdSchema,
	query: z.string().min(1).max(2000),
	actor: ActorSchema,
});

export const StatsQuerySchema = z.object({
	tenantId: TenantIdSchema,
	actor: ActorSchema,
});

export const AuditLogQuerySchema = z.object({
	tenantId: TenantIdSchema,
	limit: z.coerce.number().int().min(1).max(200).optional(),
	offset: z.coerce.number().int().min(0).optional(),
	actor: ActorSchema,
});

export const DemoBodySchema = z.object({
	tenantId: TenantIdSchema,
	actor: ActorSchema,
	decisionId: z.string().uuid().optional(),
});

export const UpdateMemoryBodySchema = z.object({
	tenantId: TenantIdSchema,
	actor: ActorSchema,
	title: z.string().max(500).optional(),
	content: z.string().min(1).max(100_000).optional(),
	sensitivity: SensitivitySchema.optional(),
	visibility: VisibilitySchema.optional(),
	confidence: z.number().min(0).max(1).optional(),
	importance: z.number().min(0).max(1).optional(),
	expiresAt: z.string().datetime().nullable().optional(),
	structured: z
		.record(z.string(), z.unknown())
		.refine(
			(v) => Object.keys(v).length <= 200,
			"structured must have ≤ 200 keys",
		)
		.nullable()
		.optional(),
});

export const DeleteMemoryBodySchema = z.object({
	tenantId: TenantIdSchema,
	actor: ActorSchema,
	reason: z.string().max(2000).optional(),
});

export const ArchiveBodySchema = z.object({
	tenantId: TenantIdSchema,
	actor: ActorSchema,
	reason: z.string().max(2000).optional(),
});

export const ContextBodySchema = z.object({
	tenantId: TenantIdSchema,
	actor: ActorSchema,
	query: z.string().min(1).max(2000),
	scope: ScopeSchema.optional(),
	types: z.array(MemoryTypeSchema).optional(),
	tokenBudget: z.number().int().min(100).max(100_000).default(4000),
	candidateK: z.coerce.number().int().min(1).max(200).optional(),
});

export const BatchRememberBodySchema = z.object({
	tenantId: TenantIdSchema,
	actor: ActorSchema,
	memories: z
		.array(RememberBodySchema.omit({ tenantId: true, actor: true }))
		.min(1)
		.max(100),
});
