import { sql } from "drizzle-orm";
import { makeDb } from "../src/db/client";
import { GeminiEmbeddingAdapter } from "../src/adapters/gemini-embedding";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { evaluateRecall } from "./evaluate-recall";
import { evaluateDedup } from "./evaluate-dedup";
import { evaluateConflict } from "./evaluate-conflict";
import { evaluateSupersession } from "./evaluate-supersession";
import { evaluateLatency } from "./evaluate-latency";
import { printReport } from "./report";

const TENANT = `eval-${Date.now()}`;

async function main() {
	if (!process.env["DATABASE_URL"]) {
		console.error("ERROR: DATABASE_URL is required");
		process.exit(1);
	}

	const { db, queryClient } = makeDb(process.env["DATABASE_URL"]);
	const embed = process.env["GEMINI_API_KEY"]
		? new GeminiEmbeddingAdapter(process.env["GEMINI_API_KEY"])
		: new FakeEmbeddingAdapter();

	console.log(`\nT-super Evaluation`);
	console.log(`Tenant:    ${TENANT}`);
	console.log(
		`Embedding: ${embed.constructor.name} (${embed.model}, ${embed.dim}-dim)`,
	);
	console.log(`Running...`);

	try {
		process.stdout.write("  [1/5] Recall quality...      ");
		const recall = await evaluateRecall(db, embed, TENANT);
		console.log("done");

		process.stdout.write("  [2/5] Deduplication...       ");
		const dedup = await evaluateDedup(db, embed, TENANT);
		console.log("done");

		process.stdout.write("  [3/5] Conflict detection...  ");
		const conflict = await evaluateConflict(db, embed, TENANT);
		console.log("done");

		process.stdout.write("  [4/5] Auto-supersession...   ");
		const supersession = await evaluateSupersession(db, embed, TENANT);
		console.log("done");

		process.stdout.write("  [5/5] Latency benchmark...   ");
		const latency = await evaluateLatency(db, embed, TENANT);
		console.log("done");

		printReport({
			embed: embed.constructor.name,
			model: embed.model,
			dim: embed.dim,
			recall,
			dedup,
			conflict,
			supersession,
			latency,
		});
	} finally {
		await db.execute(sql`DELETE FROM memories WHERE tenant_id = ${TENANT}`);
		await db.execute(
			sql`DELETE FROM workflow_states WHERE tenant_id = ${TENANT}`,
		);
		await queryClient.end();
	}
}

main().catch((e) => {
	console.error("\nEvaluation failed:", e);
	process.exit(1);
});
