import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { SENSITIVITY_RANK, type Actor } from "../types";
import { visibilityPermissionSql } from "../permission-sql";

export type LockedMemoryRow = Record<string, unknown> & {
	id: string;
	status: string;
	review_state: string;
};

/**
 * Opens a transaction, SELECT … FOR UPDATE-locks the memory row, checks visibility
 * and sensitivity, then calls `fn` with the transaction and the locked row.
 *
 * Throws NOT_FOUND if the row is missing or inaccessible.
 * Throws WRONG_STATUS if `allowStatuses` is set and the current status is not in the list.
 */
export async function withLockedMemory<T>(
	db: PostgresJsDatabase<any>,
	opts: {
		memoryId: string;
		tenantId: string;
		actor: Actor;
		/** If provided, throws WRONG_STATUS unless row.status is in this list. */
		allowStatuses?: string[];
	},
	fn: (tx: PostgresJsDatabase<any>, row: LockedMemoryRow) => Promise<T>,
): Promise<T> {
	const clearance = SENSITIVITY_RANK[opts.actor.clearance ?? "internal"];

	return db.transaction(async (tx) => {
		const existing = await tx.execute(sql`
      SELECT m.id, m.status, m.review_state
      FROM memories m
      WHERE m.id = ${opts.memoryId}::uuid
        AND m.tenant_id = ${opts.tenantId}
        AND m.status <> 'deleted'
        AND m.sensitivity_rank <= ${clearance}
        AND ${visibilityPermissionSql("m", opts.actor)}
      LIMIT 1
      FOR UPDATE
    `);
		if (existing.length === 0) {
			throw Object.assign(new Error("Memory not found"), { code: "NOT_FOUND" });
		}
		const row = existing[0] as LockedMemoryRow;
		if (opts.allowStatuses && !opts.allowStatuses.includes(row.status)) {
			throw Object.assign(
				new Error(
					`Cannot perform operation on memory with status '${row.status}'`,
				),
				{ code: "WRONG_STATUS" },
			);
		}
		return fn(tx, row);
	});
}
