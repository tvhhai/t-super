import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

/**
 * After a memory is approved, rejected, deleted, or archived, remove it from
 * the `conflicts_with` arrays of all opposing memories. Any opposing memory
 * whose `conflicts_with` becomes empty is promoted back to `review_state = 'none'`.
 *
 * Must be called inside an existing transaction.
 */
export async function resolveOpposingConflicts(
	tx: PostgresJsDatabase<any>,
	tenantId: string,
	resolvedId: string,
): Promise<void> {
	// Remove the resolved memory's UUID from all opposing conflicts_with arrays.
	await tx.execute(sql`
    UPDATE memories
    SET conflicts_with = array_remove(conflicts_with, ${resolvedId}::uuid),
        updated_at = now()
    WHERE tenant_id = ${tenantId}
      AND ${resolvedId}::uuid = ANY(conflicts_with)
  `);
	// Promote opposing memories whose conflict list is now empty back to 'none'.
	await tx.execute(sql`
    UPDATE memories
    SET review_state = 'none', updated_at = now()
    WHERE tenant_id = ${tenantId}
      AND review_state = 'needs_review'
      AND (conflicts_with IS NULL OR cardinality(conflicts_with) = 0)
  `);
}
