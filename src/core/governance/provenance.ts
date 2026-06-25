import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { SENSITIVITY_RANK, type Actor } from "../types";
import { visibilityPermissionSql } from "../permission-sql";

export interface ProvenanceInput {
	tenantId: string;
	memoryId: string;
	actor: Actor;
}

export interface AuditEntry {
	id: string;
	actorId: string | null;
	action: string;
	detail: Record<string, unknown> | null;
	createdAt: string;
}

export interface ProvenanceResult {
	memoryId: string;
	memory: {
		id: string;
		type: string;
		title: string | null;
		content: string;
		sensitivity: string;
		status: string;
		createdBy: string | null;
		createdAt: string;
		updatedAt: string;
	} | null;
	auditTrail: AuditEntry[];
}

export async function getProvenance(
	db: PostgresJsDatabase<any>,
	input: ProvenanceInput,
): Promise<ProvenanceResult> {
	const clearance = SENSITIVITY_RANK[input.actor.clearance ?? "internal"];

	const memRows = await db.execute(sql`
    SELECT m.id, m.type, m.title, m.content, m.sensitivity, m.status,
           m.created_by, m.created_at, m.updated_at
    FROM memories m
    WHERE m.id = ${input.memoryId}
      AND m.tenant_id = ${input.tenantId}
      AND m.sensitivity_rank <= ${clearance}
      AND ${visibilityPermissionSql("m", input.actor)}
    LIMIT 1
  `);

	const memory =
		memRows.length > 0
			? (() => {
					const r = memRows[0] as unknown as {
						id: string;
						type: string;
						title: string | null;
						content: string;
						sensitivity: string;
						status: string;
						created_by: string | null;
						created_at: string;
						updated_at: string;
					};
					return {
						id: r.id,
						type: r.type,
						title: r.title,
						content: r.content,
						sensitivity: r.sensitivity,
						status: r.status,
						createdBy: r.created_by,
						createdAt: r.created_at,
						updatedAt: r.updated_at,
					};
				})()
			: null;

	// Don't leak audit trail if caller can't see the memory itself
	if (memory === null) {
		return { memoryId: input.memoryId, memory: null, auditTrail: [] };
	}

	const auditRows = await db.execute(sql`
    SELECT id::text, actor_id, action, detail, created_at
    FROM audit_log
    WHERE tenant_id = ${input.tenantId} AND memory_id = ${input.memoryId}
    ORDER BY created_at ASC
  `);

	const auditTrail: AuditEntry[] = auditRows.map((r) => {
		const row = r as unknown as {
			id: string;
			actor_id: string | null;
			action: string;
			detail: Record<string, unknown> | null;
			created_at: string;
		};
		return {
			id: row.id,
			actorId: row.actor_id,
			action: row.action,
			detail: row.detail,
			createdAt: row.created_at,
		};
	});

	return { memoryId: input.memoryId, memory, auditTrail };
}
