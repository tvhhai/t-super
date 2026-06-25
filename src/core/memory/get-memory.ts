import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { Actor } from "../types";
import { SENSITIVITY_RANK } from "../types";
import { visibilityPermissionSql } from "../permission-sql";

export interface GetMemoryInput {
	tenantId: string;
	memoryId: string;
	actor: Actor;
}

export interface MemoryDetail {
	id: string;
	tenantId: string;
	type: string;
	title: string | null;
	content: string;
	sensitivity: string;
	visibility: string;
	status: string;
	reviewState: string;
	embeddingStatus: string;
	confidence: number | null;
	importance: number | null;
	createdBy: string | null;
	createdAt: string;
	updatedAt: string;
	expiresAt: string | null;
	scope: {
		orgId: string | null;
		teamId: string | null;
		projectId: string | null;
		workflowId: string | null;
		userId: string | null;
	};
	structured: Record<string, unknown> | null;
	structuredKey: string | null;
	conflictsWith: string[] | null;
	supersedes: string[] | null;
}

export async function getMemoryById(
	db: PostgresJsDatabase<any>,
	{ tenantId, memoryId, actor }: GetMemoryInput,
): Promise<MemoryDetail | null> {
	const clearance = SENSITIVITY_RANK[actor.clearance ?? "internal"];
	const rows = await db.execute(sql`
    SELECT m.id, m.tenant_id, m.type, m.title, m.content, m.sensitivity, m.visibility,
           m.status, m.review_state, m.embedding_status, m.confidence, m.importance, m.created_by,
           m.created_at, m.updated_at, m.expires_at,
           m.scope_org_id, m.scope_team_id, m.scope_project_id, m.scope_workflow_id, m.scope_user_id,
           m.structured, m.structured_key,
           m.conflicts_with::text[] AS conflicts_with,
           m.supersedes::text[] AS supersedes
    FROM memories m
    WHERE m.id = ${memoryId}::uuid
      AND m.tenant_id = ${tenantId}
      AND m.status <> 'deleted'
      AND m.sensitivity_rank <= ${clearance}
      AND ${visibilityPermissionSql("m", actor)}
    LIMIT 1
  `);
	if (rows.length === 0) return null;
	const r = rows[0] as Record<string, unknown>;
	return {
		id: r["id"] as string,
		tenantId: r["tenant_id"] as string,
		type: r["type"] as string,
		title: (r["title"] ?? null) as string | null,
		content: r["content"] as string,
		sensitivity: r["sensitivity"] as string,
		visibility: r["visibility"] as string,
		status: r["status"] as string,
		reviewState: r["review_state"] as string,
		embeddingStatus: r["embedding_status"] as string,
		confidence: r["confidence"] != null ? Number(r["confidence"]) : null,
		importance: r["importance"] != null ? Number(r["importance"]) : null,
		createdBy: (r["created_by"] ?? null) as string | null,
		createdAt: String(r["created_at"]),
		updatedAt: String(r["updated_at"]),
		expiresAt: r["expires_at"] != null ? String(r["expires_at"]) : null,
		scope: {
			orgId: (r["scope_org_id"] ?? null) as string | null,
			teamId: (r["scope_team_id"] ?? null) as string | null,
			projectId: (r["scope_project_id"] ?? null) as string | null,
			workflowId: (r["scope_workflow_id"] ?? null) as string | null,
			userId: (r["scope_user_id"] ?? null) as string | null,
		},
		structured: (r["structured"] ?? null) as Record<string, unknown> | null,
		structuredKey: (r["structured_key"] ?? null) as string | null,
		conflictsWith: (r["conflicts_with"] ?? null) as string[] | null,
		supersedes: (r["supersedes"] ?? null) as string[] | null,
	};
}
