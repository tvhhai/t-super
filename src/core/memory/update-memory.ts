import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { EmbeddingAdapter } from "../../adapters/embedding";
import { contentHash } from "../hash";
import { visibilityPermissionSql } from "../permission-sql";
import { SENSITIVITY_RANK, type Scope } from "../types";
import { updateInPlace } from "./update-memory-metadata";
import { reviseMemory } from "./update-memory-revision";
import type {
	UpdateMemoryInput,
	UpdateMemoryResult,
} from "./update-memory-types";

export type {
	UpdateMemoryInput,
	UpdateMemoryResult,
} from "./update-memory-types";

/**
 * Update a memory's mutable fields.
 *
 * Content changes create a new revision record. Metadata-only changes update the
 * existing row in place. Identical content hashes are treated as no-op content
 * changes and fall through to the metadata path.
 */
export async function updateMemory(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	input: UpdateMemoryInput,
): Promise<UpdateMemoryResult> {
	const clearance = SENSITIVITY_RANK[input.actor.clearance ?? "internal"];

	const quickCheck = await db.execute(sql`
    SELECT id, content_hash, type, structured_key,
           scope_org_id, scope_team_id, scope_project_id, scope_workflow_id, scope_user_id
    FROM memories
    WHERE id = ${input.memoryId}::uuid
      AND tenant_id = ${input.tenantId}
      AND status <> 'deleted'
      AND sensitivity_rank <= ${clearance}
      AND ${visibilityPermissionSql("memories", input.actor)}
    LIMIT 1
  `);
	if (quickCheck.length === 0) {
		throw Object.assign(new Error("Memory not found"), { code: "NOT_FOUND" });
	}

	const preRow = quickCheck[0] as Record<string, unknown>;
	const scope = memoryScopeFromRow(preRow);
	const newHash =
		input.content !== undefined
			? contentHash(input.content, input.tenantId, scope)
			: null;
	const isRevision =
		newHash !== null && newHash !== (preRow["content_hash"] as string);

	if (isRevision) {
		return reviseMemory(db, embed, input, newHash, scope, preRow);
	}
	return updateInPlace(db, input);
}

function memoryScopeFromRow(row: Record<string, unknown>): Scope {
	return {
		orgId: (row["scope_org_id"] as string | null) ?? undefined,
		teamId: (row["scope_team_id"] as string | null) ?? undefined,
		projectId: (row["scope_project_id"] as string | null) ?? undefined,
		workflowId: (row["scope_workflow_id"] as string | null) ?? undefined,
		userId: (row["scope_user_id"] as string | null) ?? undefined,
	};
}
