import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { EmbeddingAdapter } from "../adapters/embedding";
import type { LLMAdapter } from "../adapters/llm";
import { remember } from "../core/memory/remember";
import { recallHybrid } from "../core/memory/recall";
import { dispute } from "../core/governance/dispute";
import { summarizeSession } from "../core/session/summarize-session";
import { updateWorkflowState } from "../core/session/update-workflow-state";
import { explainMemory } from "../core/memory/explain";
import { assembleContext } from "../core/memory/context";
import { getMemoriesByEntity } from "../core/memory/entity";
import {
	RememberBodySchema,
	RecallQuerySchema,
	SummarizeSessionBodySchema,
	UpdateWorkflowStateBodySchema,
	ExplainBodySchema,
	ContextBodySchema,
	BatchRememberBodySchema,
	EntityQuerySchema,
	ActorSchema,
} from "../core/schemas";
import { z } from "zod";

export interface McpTool {
	name: string;
	description: string;
	inputSchema: Record<string, unknown>;
	execute(input: unknown): Promise<unknown>;
}

// MCP dispute carries memoryId in the payload (no path param in MCP).
const McpDisputeSchema = z.object({
	tenantId: z.string().min(1),
	memoryId: z.string().uuid(),
	reason: z.string().min(1).max(5000),
	actor: ActorSchema,
});

function toJsonSchema(schema: z.ZodTypeAny): Record<string, unknown> {
	return z.toJSONSchema(schema) as Record<string, unknown>;
}

export function buildTools(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	llm?: LLMAdapter,
): Record<string, McpTool> {
	return {
		remember: {
			name: "remember",
			description:
				"Store a new memory or update an existing one (dedup by content hash). Runs conflict detection on write.",
			inputSchema: toJsonSchema(RememberBodySchema),
			async execute(input: unknown) {
				const body = RememberBodySchema.parse(input);
				return remember(db, embed, {
					...body,
					createdBy: body.actor.userId,
					expiresAt: body.expiresAt ? new Date(body.expiresAt) : undefined,
				});
			},
		},

		recall: {
			name: "recall",
			description:
				"Search memories using hybrid FTS + vector recall with RRF fusion. All governance rules (scope, sensitivity, permission) are enforced.",
			inputSchema: toJsonSchema(RecallQuerySchema),
			async execute(input: unknown) {
				const req = RecallQuerySchema.parse(input);
				const results = await recallHybrid(db, embed, req);
				return { results, count: results.length };
			},
		},

		dispute: {
			name: "dispute",
			description:
				"Flag a memory as contested. Sets its review_state to 'disputed' (lifecycle status unchanged) and logs the reason.",
			inputSchema: toJsonSchema(McpDisputeSchema),
			async execute(input: unknown) {
				const body = McpDisputeSchema.parse(input);
				return dispute(db, {
					tenantId: body.tenantId,
					memoryId: body.memoryId,
					reason: body.reason,
					actor: body.actor,
				});
			},
		},

		summarize_session: {
			name: "summarize_session",
			description:
				"Aggregate a list of session memories into a single workflow-type summary memory.",
			inputSchema: toJsonSchema(SummarizeSessionBodySchema),
			async execute(input: unknown) {
				const body = SummarizeSessionBodySchema.parse(input);
				return summarizeSession(db, embed, body, llm);
			},
		},

		update_workflow_state: {
			name: "update_workflow_state",
			description:
				"Upsert workflow state by (tenantId, workflowType, subjectId). Creates on first call, updates on subsequent calls.",
			inputSchema: toJsonSchema(UpdateWorkflowStateBodySchema),
			async execute(input: unknown) {
				const body = UpdateWorkflowStateBodySchema.parse(input);
				return updateWorkflowState(db, body);
			},
		},

		explain: {
			name: "explain",
			description:
				"Explain why a specific memory would be recalled for a query. Returns vector distance, semantic similarity, FTS rank, audit trail, and a human-readable explanation string.",
			inputSchema: toJsonSchema(
				ExplainBodySchema.extend({ memoryId: z.string().uuid() }),
			),
			async execute(input: unknown) {
				const schema = ExplainBodySchema.extend({
					memoryId: z.string().uuid(),
				});
				const body = schema.parse(input);
				const result = await explainMemory(db, embed, body);
				if (result === null)
					throw new Error("Memory not found or permission denied");
				return result;
			},
		},

		assemble_context: {
			name: "assemble_context",
			description:
				"Retrieve a token-budgeted bundle of relevant memories for agent context injection. Runs hybrid recall internally, then trims to fit within tokenBudget (default 4000 tokens).",
			inputSchema: toJsonSchema(ContextBodySchema),
			async execute(input: unknown) {
				const body = ContextBodySchema.parse(input);
				return assembleContext(db, embed, body);
			},
		},

		batch_remember: {
			name: "batch_remember",
			description:
				"Write up to 100 memories in a single call. Processed sequentially to preserve conflict-detection ordering. Each item uses the same schema as remember minus tenantId and actor.",
			inputSchema: toJsonSchema(BatchRememberBodySchema),
			async execute(input: unknown) {
				const body = BatchRememberBodySchema.parse(input);
				const results = [];
				for (const m of body.memories) {
					const r = await remember(db, embed, {
						...m,
						tenantId: body.tenantId,
						createdBy: body.actor.userId,
						expiresAt: m.expiresAt ? new Date(m.expiresAt) : undefined,
					});
					results.push(r);
				}
				return { results, count: results.length };
			},
		},

		recall_by_entity: {
			name: "recall_by_entity",
			description:
				"Return all active or superseded memories sharing a structuredKey across any memory type — entity-level identity resolution. Ordered by confidence DESC.",
			inputSchema: toJsonSchema(EntityQuerySchema),
			async execute(input: unknown) {
				const body = EntityQuerySchema.parse(input);
				return getMemoriesByEntity(db, body);
			},
		},
	};
}
