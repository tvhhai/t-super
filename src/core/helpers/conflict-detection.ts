import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { MemoryType, Scope } from "../types";

const SIM_LOW = 0.9;
const SIM_HIGH = 0.98;

export interface ConflictDetectionOpts {
	newId: string;
	tenantId: string;
	type: MemoryType;
	scope: Scope;
	structuredKey: string | null;
	embeddingRaw: ReturnType<typeof sql.raw>;
	embeddingStatus: "ready" | "pending";
	confidence: number | null;
	createdBy: string | null;
}

/**
 * Detect conflicts between the newly inserted memory and existing active memories.
 * Handles supersession (auto, when confidence is higher) and flagging (needs_review).
 * Must be called inside an open transaction.
 */
export async function runConflictDetection(
	tx: PostgresJsDatabase<any>,
	opts: ConflictDetectionOpts,
): Promise<void> {
	const {
		newId,
		tenantId,
		type,
		scope,
		structuredKey,
		embeddingRaw,
		embeddingStatus,
		confidence,
		createdBy,
	} = opts;

	const similarityExpr =
		embeddingStatus === "ready"
			? sql`1 - (embedding <=> ${embeddingRaw})`
			: sql`NULL::float`;

	const conflicts = await tx.execute(sql`
    WITH candidate AS (
      SELECT id, confidence,
             ${similarityExpr} AS similarity,
             (structured_key IS NOT NULL AND structured_key = ${structuredKey ?? null}) AS key_match
      FROM memories
      WHERE tenant_id = ${tenantId}
        AND id <> ${newId}::uuid
        AND status = 'active'
        AND type = ${type}
        AND scope_org_id      IS NOT DISTINCT FROM ${scope.orgId ?? null}
        AND scope_team_id     IS NOT DISTINCT FROM ${scope.teamId ?? null}
        AND scope_project_id  IS NOT DISTINCT FROM ${scope.projectId ?? null}
        AND scope_workflow_id IS NOT DISTINCT FROM ${scope.workflowId ?? null}
        AND scope_user_id     IS NOT DISTINCT FROM ${scope.userId ?? null}
    )
    SELECT id, confidence FROM candidate
    WHERE key_match = true
       OR (similarity IS NOT NULL AND similarity >= ${SIM_LOW} AND similarity < ${SIM_HIGH})
  `);

	if (conflicts.length === 0) return;

	const conflictRows = conflicts as unknown as Array<{
		id: string;
		confidence: number | null;
	}>;
	const otherIds = conflictRows.map((r) => r.id);
	const idsLiteral = sql.raw(
		`ARRAY[${otherIds.map((x) => `'${x}'`).join(",")}]::uuid[]`,
	);

	const newConf = confidence ?? null;
	// NULL confidence means unknown trust, not low trust. Do not silently
	// supersede unknown-trust memories; route them through review instead.
	const canSupersede =
		newConf !== null &&
		conflictRows.every((r) => r.confidence !== null && r.confidence < newConf);

	if (canSupersede) {
		await tx.execute(
			sql`UPDATE memories SET status = 'superseded' WHERE id = ANY(${idsLiteral})`,
		);
		await tx.execute(
			sql`UPDATE memories SET supersedes = ${idsLiteral} WHERE id = ${newId}::uuid`,
		);
		await tx.execute(sql`
      INSERT INTO audit_log (tenant_id, actor_id, action, memory_id, detail)
      VALUES (${tenantId}, ${createdBy ?? null}, 'supersede', ${newId}::uuid,
              ${JSON.stringify({ supersedes: otherIds })})
    `);
	} else {
		await tx.execute(sql`
      UPDATE memories SET conflicts_with = ${idsLiteral}, review_state = 'needs_review'
      WHERE id = ${newId}::uuid
    `);
		await tx.execute(sql`
      UPDATE memories
      SET conflicts_with = array_append(coalesce(conflicts_with, '{}'), ${newId}::uuid),
          review_state = 'needs_review'
      WHERE id = ANY(${idsLiteral})
    `);
		await tx.execute(sql`
      INSERT INTO audit_log (tenant_id, actor_id, action, memory_id, detail)
      VALUES (${tenantId}, ${createdBy ?? null}, 'conflict_flag', ${newId}::uuid,
              ${JSON.stringify({ conflictsWith: otherIds })})
    `);
	}
}
