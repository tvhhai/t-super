import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { EmbeddingAdapter } from "../src/adapters/embedding";
import { remember } from "../src/core/memory/remember";

export interface DedupResult {
	duplicatesSent: number;
	correctlyDeduped: number;
	dedupRate: number;
	uniquesSent: number;
	falselyDeduped: number;
	falsePositiveRate: number;
}

export async function evaluateDedup(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	tenantId: string,
): Promise<DedupResult> {
	const base = {
		tenantId,
		type: "knowledge" as const,
		sensitivity: "internal" as const,
		sourceType: "document" as const,
		createdBy: "eval-dedup",
		scope: { projectId: "eval-dedup" },
		visibility: "organization" as const,
	};

	// Exact-duplicate test: same content sent 3×; 2nd and 3rd must be deduped
	const dupContent =
		"Dedup test A: The company holiday schedule is published every December for the following year.";
	const d1 = await remember(db, embed, { ...base, content: dupContent });
	const d2 = await remember(db, embed, { ...base, content: dupContent });
	const d3 = await remember(db, embed, { ...base, content: dupContent });

	// Unique-content test: two distinct facts must NOT be deduped
	const u1 = await remember(db, embed, {
		...base,
		content:
			"Unique eval fact X: The annual team offsite is held in July every year.",
	});
	const u2 = await remember(db, embed, {
		...base,
		content:
			"Unique eval fact Y: Engineering retrospectives are held at the end of each quarter.",
	});

	const duplicatesSent = 2; // d2, d3 are duplicates of d1
	const correctlyDeduped = [d2.deduped, d3.deduped].filter(Boolean).length;
	const uniquesSent = 2;
	const falselyDeduped = [u1.deduped, u2.deduped].filter(Boolean).length;

	// d1 itself must NOT be deduped (first write)
	const firstWriteFalseDedup = d1.deduped ? 1 : 0;

	return {
		duplicatesSent,
		correctlyDeduped,
		dedupRate: duplicatesSent > 0 ? correctlyDeduped / duplicatesSent : 0,
		uniquesSent: uniquesSent + 1,
		falselyDeduped: falselyDeduped + firstWriteFalseDedup,
		falsePositiveRate:
			(falselyDeduped + firstWriteFalseDedup) / (uniquesSent + 1),
	};
}
