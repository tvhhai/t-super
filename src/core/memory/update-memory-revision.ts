import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { EmbeddingAdapter } from "../../adapters/embedding";
import { resolveOpposingConflicts } from "../helpers/conflict-cleanup";
import { runConflictDetection } from "../helpers/conflict-detection";
import type { MemoryType, Scope } from "../types";
import {
	META_KEYS,
	type UpdateMemoryInput,
	type UpdateMemoryResult,
} from "./update-memory-types";

export async function reviseMemory(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	input: UpdateMemoryInput,
	newHash: string,
	scope: Scope,
	preRow: Record<string, unknown>,
): Promise<UpdateMemoryResult> {
	const content = input.content!;

	let embeddingRaw = sql.raw("NULL");
	let embeddingStatus = "pending";
	try {
		const [vector] = await embed.embed([content]);
		embeddingRaw = sql.raw(`'[${vector!.join(",")}]'::vector`);
		embeddingStatus = "ready";
	} catch {
		// FTS recall still works while the embedding job is pending.
	}

	const titleExpr =
		input.title !== undefined ? sql`${input.title}` : sql.raw("title");
	const sensitivityExpr =
		input.sensitivity !== undefined
			? sql`${input.sensitivity}::sensitivity`
			: sql.raw("sensitivity");
	const visibilityExpr =
		input.visibility !== undefined
			? sql`${input.visibility}`
			: sql.raw("visibility");
	const confidenceExpr =
		input.confidence !== undefined
			? sql`${input.confidence}`
			: sql.raw("confidence");
	const importanceExpr =
		input.importance !== undefined
			? sql`${input.importance}`
			: sql.raw("importance");
	const expiresExpr =
		"expiresAt" in input
			? sql`${input.expiresAt ?? null}`
			: sql.raw("expires_at");
	const structuredExpr =
		"structured" in input
			? sql`${input.structured ? JSON.stringify(input.structured) : null}::jsonb`
			: sql.raw("structured");

	const changedFields = Object.keys(input).filter(
		(k) => k === "content" || META_KEYS.includes(k),
	);

	return db.transaction(async (tx) => {
		const inserted = await tx.execute(sql`
      INSERT INTO memories (
        tenant_id, scope_org_id, scope_team_id, scope_project_id, scope_workflow_id, scope_user_id,
        type, title, content, structured, metadata,
        source_type, source_id, source_uri, created_by,
        visibility, allowed_roles, allowed_users, sensitivity,
        status, confidence, importance, expires_at, supersedes, conflicts_with,
        content_hash, structured_key, embedding, embedding_status
      )
      SELECT
        tenant_id, scope_org_id, scope_team_id, scope_project_id, scope_workflow_id, scope_user_id,
        type, ${titleExpr}, ${content}, ${structuredExpr}, metadata,
        source_type, source_id, source_uri, ${input.actor.userId},
        ${visibilityExpr}, allowed_roles, allowed_users, ${sensitivityExpr},
        'active', ${confidenceExpr}, ${importanceExpr}, ${expiresExpr},
        ARRAY[${input.memoryId}::uuid], NULL,
        ${newHash}, structured_key, ${embeddingRaw}, ${embeddingStatus}
      FROM memories
      WHERE id = ${input.memoryId}::uuid AND tenant_id = ${input.tenantId}
      RETURNING id
    `);
		const newId = (inserted[0] as { id: string }).id;

		await tx.execute(sql`
      UPDATE memories SET status = 'superseded', updated_at = now()
      WHERE id = ${input.memoryId}::uuid AND tenant_id = ${input.tenantId}
    `);

		await resolveOpposingConflicts(tx, input.tenantId, input.memoryId);

		await tx.execute(sql`
      INSERT INTO audit_log (tenant_id, actor_id, action, memory_id, detail)
      VALUES
        (${input.tenantId}, ${input.actor.userId}, 'supersede', ${input.memoryId}::uuid,
         ${JSON.stringify({ supersededBy: newId, reason: "content_revision" })}),
        (${input.tenantId}, ${input.actor.userId}, 'revise', ${newId}::uuid,
         ${JSON.stringify({ supersedes: input.memoryId, fields: changedFields })})
    `);

		await runConflictDetection(tx, {
			newId,
			tenantId: input.tenantId,
			type: preRow["type"] as MemoryType,
			scope,
			structuredKey: (preRow["structured_key"] as string | null) ?? null,
			embeddingRaw,
			embeddingStatus: embeddingStatus as "ready" | "pending",
			confidence: input.confidence ?? null,
			createdBy: input.actor.userId,
		});

		return { memoryId: newId, revised: true, supersededId: input.memoryId };
	});
}
