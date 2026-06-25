import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { EmbeddingAdapter } from "../../adapters/embedding";
import type { LLMAdapter } from "../../adapters/llm";
import { remember } from "../memory/remember";
import { SENSITIVITY_RANK, type Actor } from "../types";
import { visibilityPermissionSql } from "../permission-sql";

export interface SummarizeSessionInput {
	tenantId: string;
	sessionMemoryIds: string[];
	workflowId?: string;
	actor: Actor;
}

export interface SummarizeSessionResult {
	summaryMemoryId: string;
	sourceCount: number;
}

function buildSummarizePrompt(items: string[], sensitivity: string): string {
	const numbered = items.map((c, i) => `[${i + 1}] ${c}`).join("\n\n");
	return `You are summarizing a session's memory entries for an enterprise AI agent system.

Below are ${items.length} memory item${items.length === 1 ? "" : "s"} from this session (sensitivity: ${sensitivity}). Write a concise, coherent summary (2–4 paragraphs) that:
- Captures the key facts, decisions, and context
- Preserves important details that should be remembered for future sessions
- Is written in clear, professional language

Memory items:
${numbered}

Summary:`;
}

export async function summarizeSession(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	input: SummarizeSessionInput,
	llm?: LLMAdapter,
): Promise<SummarizeSessionResult> {
	const idsLiteral = sql.raw(
		`ARRAY[${input.sessionMemoryIds.map((id) => `'${id}'`).join(",")}]::uuid[]`,
	);

	const clearance = SENSITIVITY_RANK[input.actor.clearance ?? "internal"];

	const rows = await db.execute(sql`
    SELECT m.content, m.sensitivity, m.scope_org_id, m.scope_team_id, m.scope_project_id, m.scope_workflow_id, m.scope_user_id
    FROM memories m
    WHERE m.id = ANY(${idsLiteral})
      AND m.tenant_id = ${input.tenantId}
      AND m.status <> 'deleted'
      AND m.sensitivity_rank <= ${clearance}
      AND ${visibilityPermissionSql("m", input.actor)}
    ORDER BY m.created_at ASC
  `);

	if (rows.length === 0) {
		throw Object.assign(new Error("No memories found for given IDs"), {
			code: "NOT_FOUND",
		});
	}

	// Determine the most restrictive sensitivity across all session memories.
	const sensitivityOrder = [
		"public",
		"internal",
		"confidential",
		"restricted",
	] as const;
	let maxSensitivityIdx = 0;
	for (const r of rows as Array<Record<string, unknown>>) {
		const idx = sensitivityOrder.indexOf(r["sensitivity"] as any);
		if (idx > maxSensitivityIdx) maxSensitivityIdx = idx;
	}
	const sensitivity = sensitivityOrder[maxSensitivityIdx]!;

	const contents = (rows as Array<Record<string, unknown>>).map(
		(r) => r["content"] as string,
	);

	let summary: string;
	if (llm) {
		const prompt = buildSummarizePrompt(contents, sensitivity);
		summary = await llm.summarize(prompt);
	} else {
		// Fallback: naive concatenation (used in tests and when no LLM is configured).
		const combined = contents.map((c, i) => `[${i + 1}] ${c}`).join("\n\n");
		summary = `Session summary (${rows.length} memories):\n\n${combined}`;
	}

	// Use scope from first memory as the session scope.
	const first = rows[0] as Record<string, unknown>;
	const result = await remember(db, embed, {
		tenantId: input.tenantId,
		type: "workflow",
		content: summary,
		sensitivity,
		sourceType: "workflow",
		scope: {
			orgId: (first["scope_org_id"] as string | null) ?? undefined,
			teamId: (first["scope_team_id"] as string | null) ?? undefined,
			projectId: (first["scope_project_id"] as string | null) ?? undefined,
			workflowId:
				input.workflowId ??
				(first["scope_workflow_id"] as string | null) ??
				undefined,
			userId: (first["scope_user_id"] as string | null) ?? undefined,
		},
		title: `Session summary — ${new Date().toISOString().slice(0, 10)}`,
		createdBy: input.actor.userId,
		visibility: "team",
		structured: { sessionMemoryIds: input.sessionMemoryIds },
		structuredKey: input.workflowId
			? `session_summary:${input.workflowId}`
			: undefined,
	});

	return { summaryMemoryId: result.id, sourceCount: rows.length };
}
