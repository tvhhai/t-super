import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { Actor } from "../types";
import { withLockedMemory } from "../helpers/with-locked-memory";

export interface DisputeInput {
	tenantId: string;
	memoryId: string;
	reason: string;
	actor: Actor;
}

export interface DisputeResult {
	memoryId: string;
	reviewState: "disputed";
}

export async function dispute(
	db: PostgresJsDatabase<any>,
	input: DisputeInput,
): Promise<DisputeResult> {
	await withLockedMemory(
		db,
		{ memoryId: input.memoryId, tenantId: input.tenantId, actor: input.actor },
		async (tx, row) => {
			await tx.execute(sql`
        UPDATE memories SET review_state = 'disputed', updated_at = now()
        WHERE id = ${input.memoryId}::uuid AND tenant_id = ${input.tenantId}
      `);
			await tx.execute(sql`
        INSERT INTO audit_log (tenant_id, actor_id, action, memory_id, detail)
        VALUES (${input.tenantId}, ${input.actor.userId}, 'dispute', ${input.memoryId}::uuid,
                ${JSON.stringify({ reason: input.reason, previousReviewState: row.review_state })})
      `);
		},
	);
	return { memoryId: input.memoryId, reviewState: "disputed" };
}
