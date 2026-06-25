import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { auditLog } from "../../db/schema";
import { contentHash } from "../hash";
import type { EmbeddingAdapter } from "../../adapters/embedding";
import type { MemoryType, Sensitivity, Scope } from "../types";
import { runConflictDetection } from "../helpers/conflict-detection";

export interface RememberInput {
	tenantId: string;
	type: MemoryType;
	content: string;
	sensitivity: Sensitivity;
	sourceType: "document" | "chat" | "workflow" | "api" | "tool" | "manual";
	scope: Scope;
	title?: string;
	structured?: Record<string, unknown>;
	structuredKey?: string;
	createdBy?: string;
	visibility?: "private" | "team" | "organization" | "custom";
	confidence?: number;
	importance?: number;
	expiresAt?: Date;
}

export interface RememberResult {
	id: string;
	deduped: boolean;
	embeddingStatus: "ready" | "pending";
}

export async function remember(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	input: RememberInput,
): Promise<RememberResult> {
	const hash = contentHash(input.content, input.tenantId, input.scope);

	// Compute embedding outside the transaction — network call must not hold an open tx.
	// Graceful failure: if provider is unavailable, insert without vector (FTS still works).
	let embeddingRaw = sql.raw("NULL");
	let embeddingStatus = "pending";
	try {
		const [vector] = await embed.embed([input.content]);
		embeddingRaw = sql.raw(`'[${vector!.join(",")}]'::vector`);
		embeddingStatus = "ready";
	} catch {
		// embeddingStatus stays "pending", embeddingRaw stays NULL — memory still stored.
	}

	let id = "";
	let deduped = false;

	await db.transaction(async (tx) => {
		// Lock any existing row for this (tenant, hash) before deciding to insert or reactivate.
		// SELECT FOR UPDATE inside the transaction eliminates the TOCTOU window (B1 fix):
		// concurrent requests for the same content_hash will queue here, not race.
		const existing = await tx.execute(sql`
      SELECT id, embedding_status FROM memories
      WHERE tenant_id = ${input.tenantId} AND content_hash = ${hash} AND status <> 'deleted'
      LIMIT 1
      FOR UPDATE
    `);

		if (existing.length > 0) {
			const row = existing[0] as unknown as {
				id: string;
				embedding_status: string;
			};
			// Reactivate so recall finds it — deduped content may have been superseded or archived.
			await tx.execute(
				sql`UPDATE memories SET status = 'active', updated_at = now() WHERE id = ${row.id}::uuid`,
			);
			await tx.execute(sql`
        INSERT INTO audit_log (tenant_id, actor_id, action, memory_id)
        VALUES (${input.tenantId}, ${input.createdBy ?? null}, 'remember', ${row.id}::uuid)
      `);
			id = row.id;
			deduped = true;
			embeddingStatus = row.embedding_status;
			return;
		}

		const inserted = await tx.execute(sql`
      INSERT INTO memories (
        tenant_id, scope_org_id, scope_team_id, scope_project_id, scope_workflow_id, scope_user_id,
        type, title, content, structured, source_type, created_by,
        visibility, sensitivity, content_hash, structured_key, embedding, embedding_status,
        confidence, importance, expires_at
      ) VALUES (
        ${input.tenantId},
        ${input.scope.orgId ?? null}, ${input.scope.teamId ?? null}, ${input.scope.projectId ?? null},
        ${input.scope.workflowId ?? null}, ${input.scope.userId ?? null},
        ${input.type}, ${input.title ?? null}, ${input.content},
        ${input.structured ? JSON.stringify(input.structured) : null},
        ${input.sourceType}, ${input.createdBy ?? null},
        ${input.visibility ?? "team"}, ${input.sensitivity}, ${hash},
        ${input.structuredKey ?? null}, ${embeddingRaw}, ${embeddingStatus},
        ${input.confidence ?? null}, ${input.importance ?? null}, ${input.expiresAt ?? null}
      )
      RETURNING id
    `);
		id = (inserted[0] as unknown as { id: string }).id;

		await tx.execute(sql`
      INSERT INTO audit_log (tenant_id, actor_id, action, memory_id)
      VALUES (${input.tenantId}, ${input.createdBy ?? null}, 'remember', ${id}::uuid)
    `);

		await runConflictDetection(tx, {
			newId: id,
			tenantId: input.tenantId,
			type: input.type,
			scope: input.scope,
			structuredKey: input.structuredKey ?? null,
			embeddingRaw,
			embeddingStatus: embeddingStatus as "ready" | "pending",
			confidence: input.confidence ?? null,
			createdBy: input.createdBy ?? null,
		});
	});

	return {
		id,
		deduped,
		embeddingStatus: embeddingStatus as "ready" | "pending",
	};
}
