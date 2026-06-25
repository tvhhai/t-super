import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { Actor } from "../types";
import { withLockedMemory } from "../helpers/with-locked-memory";
import { resolveOpposingConflicts } from "../helpers/conflict-cleanup";

export interface DeleteMemoryInput {
	tenantId: string;
	memoryId: string;
	actor: Actor;
	reason?: string;
}

export interface DeleteMemoryResult {
	memoryId: string;
	previousStatus: string;
	newStatus: "deleted";
}

export async function deleteMemory(
	db: PostgresJsDatabase<any>,
	{ tenantId, memoryId, actor, reason }: DeleteMemoryInput,
): Promise<DeleteMemoryResult> {
	const previousStatus = await withLockedMemory(
		db,
		{ memoryId, tenantId, actor },
		async (tx, row) => {
			await tx.execute(sql`
        UPDATE memories SET status = 'deleted', updated_at = now()
        WHERE id = ${memoryId}::uuid AND tenant_id = ${tenantId}
      `);
			await resolveOpposingConflicts(tx, tenantId, memoryId);
			await tx.execute(sql`
        INSERT INTO audit_log (tenant_id, actor_id, action, memory_id, detail)
        VALUES (${tenantId}, ${actor.userId}, 'delete', ${memoryId}::uuid,
                ${JSON.stringify({ previousStatus: row.status, reason: reason ?? null })})
      `);
			return row.status;
		},
	);
	return { memoryId, previousStatus, newStatus: "deleted" };
}
