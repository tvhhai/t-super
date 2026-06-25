import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { EmbeddingAdapter } from "../src/adapters/embedding";
import { remember } from "../src/core/memory/remember";

export interface ConflictResult {
	pairsSubmitted: number;
	conflictsCaught: number;
	detectionRate: number;
	bothSidesInReview: number;
	note?: string;
}

export async function evaluateConflict(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	tenantId: string,
): Promise<ConflictResult> {
	const usingReal = embed.constructor.name !== "FakeEmbeddingAdapter";

	// Use structuredKey-based conflict detection — works with both real and fake embeddings.
	// Each pair shares a structuredKey so the DB always detects them as conflicting,
	// regardless of embedding similarity.
	const pairs: Array<[string, string, string]> = [
		// [structuredKey, contentA, contentB]
		[
			"policy:refund-window",
			"The refund window is 30 days from purchase.",
			"The refund window is 14 days from purchase.",
		],
		[
			"policy:support-hours",
			"Support is available Monday to Friday, 9am to 6pm.",
			"Support is available 24/7 for all customers.",
		],
		[
			"fact:backup-frequency",
			"Database backups run daily at midnight UTC.",
			"Database backups run weekly on Sundays.",
		],
	];

	let conflictsCaught = 0;
	let bothSidesInReview = 0;

	for (const [key, contentA, contentB] of pairs) {
		const base = {
			tenantId,
			type: "knowledge" as const,
			sensitivity: "internal" as const,
			sourceType: "document" as const,
			createdBy: "eval-conflict",
			scope: { projectId: "eval-conflict" },
			visibility: "organization" as const,
			structuredKey: key,
		};

		const rA = await remember(db, embed, { ...base, content: contentA });
		const rB = await remember(db, embed, { ...base, content: contentB });

		const rows = (await db.execute(
			sql`SELECT id, review_state FROM memories WHERE id IN (${rA.id}, ${rB.id})`,
		)) as unknown as { id: string; review_state: string }[];

		// review_state = 'needs_review' when conflict was detected — not status (status stays 'active').
		const inReview = rows.filter(
			(r) => r.review_state === "needs_review",
		).length;
		if (inReview > 0) conflictsCaught++;
		if (inReview === 2) bothSidesInReview++;
	}

	return {
		pairsSubmitted: pairs.length,
		conflictsCaught,
		detectionRate: conflictsCaught / pairs.length,
		bothSidesInReview,
		note: usingReal
			? undefined
			: "structuredKey-based detection only (FakeEmbeddingAdapter; similarity path requires real embeddings)",
	};
}
