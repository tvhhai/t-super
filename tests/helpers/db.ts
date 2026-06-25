import { makeDb } from "../../src/db/client";
import { sql } from "drizzle-orm";

export async function makeTestDb() {
	const { db, queryClient } = makeDb();
	await db.execute(
		sql`TRUNCATE memories, workflow_states, audit_log, access_log RESTART IDENTITY CASCADE`,
	);
	return { db, queryClient };
}
