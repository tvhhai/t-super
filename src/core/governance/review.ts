import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { SENSITIVITY_RANK, type Actor } from "../types";
import { visibilityPermissionSql } from "../permission-sql";
import { resolveOpposingConflicts } from "../helpers/conflict-cleanup";

export interface ReviewListInput {
	tenantId: string;
	actor: Actor;
	limit?: number;
	offset?: number;
}

export interface ReviewListItem {
	id: string;
	type: string;
	title: string | null;
	content: string;
	sensitivity: string;
	status: string;
	reviewState: string;
	createdBy: string | null;
	createdAt: string;
	updatedAt: string;
}

export interface ReviewListResult {
	items: ReviewListItem[];
	total: number;
}

export async function listReview(
	db: PostgresJsDatabase<any>,
	input: ReviewListInput,
): Promise<ReviewListResult> {
	const limit = input.limit ?? 20;
	const offset = input.offset ?? 0;
	const clearance = SENSITIVITY_RANK[input.actor.clearance ?? "internal"];

	const rows = await db.execute(sql`
    SELECT m.id, m.type, m.title, m.content, m.sensitivity, m.status, m.review_state,
           m.created_by, m.created_at, m.updated_at,
           count(*) OVER () AS total_count
    FROM memories m
    WHERE m.tenant_id = ${input.tenantId}
      AND m.review_state <> 'none'
      AND m.status <> 'deleted'
      AND m.sensitivity_rank <= ${clearance}
      AND ${visibilityPermissionSql("m", input.actor)}
    ORDER BY m.updated_at DESC
    LIMIT ${limit} OFFSET ${offset}
  `);

	const total =
		rows.length > 0
			? Number((rows[0] as unknown as { total_count: string }).total_count)
			: 0;

	const items: ReviewListItem[] = rows.map((r) => {
		const row = r as unknown as {
			id: string;
			type: string;
			title: string | null;
			content: string;
			sensitivity: string;
			status: string;
			review_state: string;
			created_by: string | null;
			created_at: string;
			updated_at: string;
		};
		return {
			id: row.id,
			type: row.type,
			title: row.title,
			content: row.content,
			sensitivity: row.sensitivity,
			status: row.status,
			reviewState: row.review_state,
			createdBy: row.created_by,
			createdAt: row.created_at,
			updatedAt: row.updated_at,
		};
	});

	return { items, total };
}

export interface ApproveInput {
	tenantId: string;
	memoryId: string;
	actor: Actor;
	note?: string;
}

export interface ApproveResult {
	memoryId: string;
	previousReviewState: string;
	newReviewState: "none";
}

export async function approveMemory(
	db: PostgresJsDatabase<any>,
	input: ApproveInput,
): Promise<ApproveResult> {
	const clearance = SENSITIVITY_RANK[input.actor.clearance ?? "internal"];
	let prev: string;

	await db.transaction(async (tx) => {
		// SELECT FOR UPDATE locks the row so concurrent approve/reject cannot race.
		// Clearance and visibility re-checked inside the transaction to close the TOCTOU window.
		const existing = await tx.execute(sql`
      SELECT m.id, m.review_state FROM memories m
      WHERE m.id = ${input.memoryId}
        AND m.tenant_id = ${input.tenantId}
        AND m.status <> 'deleted'
        AND m.sensitivity_rank <= ${clearance}
        AND ${visibilityPermissionSql("m", input.actor)}
      LIMIT 1
      FOR UPDATE
    `);
		if (existing.length === 0) {
			throw Object.assign(new Error("Memory not found"), { code: "NOT_FOUND" });
		}
		prev = (existing[0] as unknown as { review_state: string }).review_state;
		if (prev === "none") {
			throw Object.assign(
				new Error(
					`Cannot approve memory with review_state 'none' — nothing under review`,
				),
				{ code: "WRONG_STATUS" },
			);
		}

		// Approve clears the governance flag; lifecycle status is already 'active'.
		await tx.execute(sql`
      UPDATE memories SET review_state = 'none', conflicts_with = NULL, updated_at = now()
      WHERE id = ${input.memoryId} AND tenant_id = ${input.tenantId}
    `);
		await resolveOpposingConflicts(tx, input.tenantId, input.memoryId);
		await tx.execute(sql`
      INSERT INTO audit_log (tenant_id, actor_id, action, memory_id, detail)
      VALUES (${input.tenantId}, ${input.actor.userId}, 'approve', ${input.memoryId},
              ${JSON.stringify({ previousReviewState: prev, note: input.note ?? null })})
    `);
	});

	return {
		memoryId: input.memoryId,
		previousReviewState: prev!,
		newReviewState: "none",
	};
}

export interface RejectInput {
	tenantId: string;
	memoryId: string;
	actor: Actor;
	reason: string;
}

export interface RejectResult {
	memoryId: string;
	previousStatus: string;
	newStatus: "deleted";
}

export async function rejectMemory(
	db: PostgresJsDatabase<any>,
	input: RejectInput,
): Promise<RejectResult> {
	const clearance = SENSITIVITY_RANK[input.actor.clearance ?? "internal"];
	let prevStatus: string;

	await db.transaction(async (tx) => {
		const existing = await tx.execute(sql`
      SELECT m.id, m.status, m.review_state FROM memories m
      WHERE m.id = ${input.memoryId}
        AND m.tenant_id = ${input.tenantId}
        AND m.status <> 'deleted'
        AND m.sensitivity_rank <= ${clearance}
        AND ${visibilityPermissionSql("m", input.actor)}
      LIMIT 1
      FOR UPDATE
    `);
		if (existing.length === 0) {
			throw Object.assign(new Error("Memory not found"), { code: "NOT_FOUND" });
		}
		const row = existing[0] as unknown as {
			status: string;
			review_state: string;
		};
		prevStatus = row.status;
		if (row.review_state === "none") {
			throw Object.assign(
				new Error(
					`Cannot reject memory with review_state 'none' — nothing under review`,
				),
				{ code: "WRONG_STATUS" },
			);
		}

		// Reject is a lifecycle decision: the contested memory is soft-deleted and the flag cleared.
		await tx.execute(sql`
      UPDATE memories SET status = 'deleted', review_state = 'none', updated_at = now()
      WHERE id = ${input.memoryId} AND tenant_id = ${input.tenantId}
    `);
		await resolveOpposingConflicts(tx, input.tenantId, input.memoryId);
		await tx.execute(sql`
      INSERT INTO audit_log (tenant_id, actor_id, action, memory_id, detail)
      VALUES (${input.tenantId}, ${input.actor.userId}, 'reject', ${input.memoryId},
              ${JSON.stringify({ previousStatus: prevStatus, reason: input.reason })})
    `);
	});

	return {
		memoryId: input.memoryId,
		previousStatus: prevStatus!,
		newStatus: "deleted",
	};
}
