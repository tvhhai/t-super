import { sql, type SQL } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
	META_KEYS,
	type UpdateMemoryInput,
	type UpdateMemoryResult,
} from "./update-memory-types";

export async function updateInPlace(
	db: PostgresJsDatabase<any>,
	input: UpdateMemoryInput,
): Promise<UpdateMemoryResult> {
	const setClauses: SQL[] = [sql`updated_at = now()`];
	if (input.title !== undefined) setClauses.push(sql`title = ${input.title}`);
	if (input.sensitivity !== undefined)
		setClauses.push(sql`sensitivity = ${input.sensitivity}::sensitivity`);
	if (input.visibility !== undefined)
		setClauses.push(sql`visibility = ${input.visibility}`);
	if (input.confidence !== undefined)
		setClauses.push(sql`confidence = ${input.confidence}`);
	if (input.importance !== undefined)
		setClauses.push(sql`importance = ${input.importance}`);
	if ("expiresAt" in input)
		setClauses.push(sql`expires_at = ${input.expiresAt ?? null}`);
	if ("structured" in input) {
		setClauses.push(
			sql`structured = ${input.structured ? JSON.stringify(input.structured) : null}`,
		);
	}

	const setClause = setClauses.reduce((acc, clause, i) =>
		i === 0 ? clause : sql`${acc}, ${clause}`,
	);
	const changedFields = Object.keys(input).filter((k) => META_KEYS.includes(k));

	await db.transaction(async (tx) => {
		const locked = await tx.execute(sql`
      SELECT id FROM memories
      WHERE id = ${input.memoryId}::uuid AND tenant_id = ${input.tenantId} AND status <> 'deleted'
      LIMIT 1
      FOR UPDATE
    `);
		if (locked.length === 0) {
			throw Object.assign(
				new Error("Memory not found or was deleted concurrently"),
				{ code: "NOT_FOUND" },
			);
		}
		await tx.execute(sql`
      UPDATE memories SET ${setClause}
      WHERE id = ${input.memoryId}::uuid AND tenant_id = ${input.tenantId}
    `);
		await tx.execute(sql`
      INSERT INTO audit_log (tenant_id, actor_id, action, memory_id, detail)
      VALUES (${input.tenantId}, ${input.actor.userId}, 'update', ${input.memoryId}::uuid,
              ${JSON.stringify({ fields: changedFields })})
    `);
	});

	return { memoryId: input.memoryId, revised: false };
}
