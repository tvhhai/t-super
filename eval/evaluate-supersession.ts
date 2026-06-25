import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { EmbeddingAdapter } from "../src/adapters/embedding";
import { remember } from "../src/core/memory/remember";

export interface SupersessionResult {
	eligiblePairs: number;
	autoSuperseded: number;
	supersessionRate: number;
	queuedInsteadOfSuperseded: number;
	note?: string;
}

export async function evaluateSupersession(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	tenantId: string,
): Promise<SupersessionResult> {
	const usingReal = embed.constructor.name !== "FakeEmbeddingAdapter";

	// Use structuredKey so conflicts are detected with both adapters.
	// Auto-supersession fires when new confidence strictly > ALL conflicting confidences.
	const cases = [
		{
			key: "state:deploy-frequency",
			low: { content: "Deployment frequency is weekly.", confidence: 0.3 },
			high: {
				content: "Deployment frequency is daily as of Q2.",
				confidence: 0.95,
			},
		},
		{
			key: "state:team-size",
			low: { content: "The engineering team has 5 members.", confidence: 0.25 },
			high: {
				content: "The engineering team has 8 members as of June.",
				confidence: 0.9,
			},
		},
		{
			key: "state:on-call-rotation",
			low: { content: "On-call rotation is every two weeks.", confidence: 0.4 },
			high: {
				content: "On-call rotation is weekly since March.",
				confidence: 0.85,
			},
		},
	];

	let autoSuperseded = 0;
	let queuedInsteadOfSuperseded = 0;

	for (const c of cases) {
		const base = {
			tenantId,
			type: "knowledge" as const,
			sensitivity: "internal" as const,
			sourceType: "document" as const,
			createdBy: "eval-supersession",
			scope: { projectId: "eval-supersession" },
			visibility: "organization" as const,
			structuredKey: c.key,
		};

		const rLow = await remember(db, embed, {
			...base,
			content: c.low.content,
			confidence: c.low.confidence,
		});
		await remember(db, embed, {
			...base,
			content: c.high.content,
			confidence: c.high.confidence,
		});

		const rows = (await db.execute(
			sql`SELECT status FROM memories WHERE id = ${rLow.id}`,
		)) as unknown as { status: string }[];

		const status = rows[0]?.status ?? "unknown";
		if (status === "superseded") autoSuperseded++;
		if (status === "needs_review") queuedInsteadOfSuperseded++;
	}

	return {
		eligiblePairs: cases.length,
		autoSuperseded,
		supersessionRate: autoSuperseded / cases.length,
		queuedInsteadOfSuperseded,
		note: usingReal
			? undefined
			: "structuredKey-based detection (FakeEmbeddingAdapter)",
	};
}
