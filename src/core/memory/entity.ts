import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { SENSITIVITY_RANK, type Actor } from "../types";
import { visibilityPermissionSql } from "../permission-sql";

export interface EntityRecallRequest {
	tenantId: string;
	actor: Actor;
	structuredKey: string;
	limit?: number;
}

export interface EntityMemory {
	id: string;
	type: string;
	title: string | null;
	content: string;
	sensitivity: string;
	confidence: number | null;
	importance: number | null;
	status: string;
	createdAt: string;
}

export interface EntityRecallResult {
	structuredKey: string;
	memories: EntityMemory[];
	count: number;
}

// Return all active memories sharing the same structuredKey (entity), permission-filtered.
// Results are ordered by confidence DESC (highest-trust first) then createdAt DESC.
export async function getMemoriesByEntity(
	db: PostgresJsDatabase<any>,
	req: EntityRecallRequest,
): Promise<EntityRecallResult> {
	const clearance = SENSITIVITY_RANK[req.actor.clearance ?? "internal"];
	const limit = req.limit ?? 50;

	const rows = await db.execute(sql`
    SELECT m.id, m.type, m.title, m.content, m.sensitivity,
           m.confidence, m.importance, m.status, m.created_at
    FROM memories m
    WHERE m.tenant_id = ${req.tenantId}
      AND m.structured_key = ${req.structuredKey}
      AND m.status IN ('active', 'superseded')
      AND (m.expires_at IS NULL OR m.expires_at > now())
      AND m.sensitivity_rank <= ${clearance}
      AND ${visibilityPermissionSql("m", req.actor)}
    ORDER BY m.confidence DESC NULLS LAST, m.created_at DESC
    LIMIT ${limit}
  `);

	const memories = (rows as Array<Record<string, unknown>>).map((r) => ({
		id: r["id"] as string,
		type: r["type"] as string,
		title: (r["title"] ?? null) as string | null,
		content: r["content"] as string,
		sensitivity: r["sensitivity"] as string,
		confidence: r["confidence"] != null ? Number(r["confidence"]) : null,
		importance: r["importance"] != null ? Number(r["importance"]) : null,
		status: r["status"] as string,
		createdAt: String(r["created_at"]),
	}));

	return { structuredKey: req.structuredKey, memories, count: memories.length };
}
