import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sha256 } from "../hash";
import type { Actor, Scope } from "../types";
import { uuidArrayLiteral } from "./recall-sql";

export async function logRecallAccess(
	db: PostgresJsDatabase<any>,
	input: {
		tenantId: string;
		actor: Actor;
		action: "recall" | "recall_hybrid";
		query: string;
		returnedIds: string[];
		scope: Scope;
	},
) {
	await db.execute(sql`
    INSERT INTO access_log (tenant_id, actor_id, action, query_hash, returned_ids, scope_hash)
    VALUES (${input.tenantId}, ${input.actor.userId}, ${input.action}, ${sha256(input.query)},
            ${uuidArrayLiteral(input.returnedIds)}, ${sha256(JSON.stringify(input.scope))})
  `);
}
