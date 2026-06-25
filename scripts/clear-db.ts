import { makeDb } from "../src/db/client";
import { sql } from "drizzle-orm";

const { db, queryClient } = makeDb(process.env["DATABASE_URL"]!);
const r = await db.execute(
	sql`TRUNCATE TABLE audit_log, access_log, workflow_states, memories RESTART IDENTITY CASCADE`,
);
const counts = await db.execute(
	sql`SELECT (SELECT count(*) FROM memories) AS memories, (SELECT count(*) FROM audit_log) AS audit_log, (SELECT count(*) FROM access_log) AS access_log, (SELECT count(*) FROM workflow_states) AS workflow_states`,
);
process.stdout.write(`Cleared. Row counts: ${JSON.stringify(counts[0])}\n`);
await queryClient.end();
