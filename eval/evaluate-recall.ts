import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { EmbeddingAdapter } from "../src/adapters/embedding";
import type { Actor } from "../src/core/types";
import { remember } from "../src/core/memory/remember";
import { recallHybrid } from "../src/core/memory/recall";
import { CORPUS, QUERIES } from "./fixtures";

export interface RecallResult {
	precisionAtK: number;
	maxAchievablePrecisionAtK: number; // upper bound given corpus relevance counts
	recallAtK: number;
	mrr: number;
	kPrecision: number;
	kRecall: number;
	numQueries: number;
	numMemories: number;
	usingRealEmbeddings: boolean;
	perQuery: {
		query: string;
		precision: number;
		recall: number;
		rr: number;
		returned: string[];
	}[];
}

const K_PRECISION = 3;
const K_RECALL = 5;

const ACTOR: Actor = {
	userId: "eval-recall",
	roles: ["admin"],
	teamIds: [],
	clearance: "restricted",
};

export async function evaluateRecall(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	tenantId: string,
): Promise<RecallResult> {
	// Seed corpus and capture fixture-id → db-uuid mapping
	const idMap: Record<string, string> = {};
	for (const mem of CORPUS) {
		const result = await remember(db, embed, {
			tenantId,
			type: mem.type,
			content: mem.content,
			sensitivity: mem.sensitivity,
			sourceType: mem.sourceType,
			createdBy: "eval-recall",
			scope: {},
			visibility: "organization",
			confidence: mem.confidence,
		});
		idMap[mem.id] = result.id;
	}

	const perQuery: RecallResult["perQuery"] = [];

	for (const q of QUERIES) {
		const results = await recallHybrid(db, embed, {
			tenantId,
			actor: ACTOR,
			query: q.query,
			candidateK: 50,
			topK: Math.max(K_PRECISION, K_RECALL),
		});

		const relevantDbIds = q.relevantIds
			.map((fid) => idMap[fid])
			.filter(Boolean) as string[];
		const returnedIds = results.map((r) => r.id);

		const topKP = returnedIds.slice(0, K_PRECISION);
		const topKR = returnedIds.slice(0, K_RECALL);

		const precisionHits = topKP.filter((id) =>
			relevantDbIds.includes(id),
		).length;
		const recallHits = topKR.filter((id) => relevantDbIds.includes(id)).length;

		const precision = topKP.length > 0 ? precisionHits / K_PRECISION : 0;
		const recall =
			relevantDbIds.length > 0 ? recallHits / relevantDbIds.length : 1;

		const firstRelevantPos = returnedIds.findIndex((id) =>
			relevantDbIds.includes(id),
		);
		const rr = firstRelevantPos >= 0 ? 1 / (firstRelevantPos + 1) : 0;

		perQuery.push({
			query: q.query.slice(0, 60),
			precision,
			recall,
			rr,
			returned: returnedIds.slice(0, K_RECALL),
		});
	}

	// Upper bound: avg of min(relevantCount, K) / K across queries
	const maxAchievablePrecisionAtK = avg(
		QUERIES.map(
			(q) => Math.min(q.relevantIds.length, K_PRECISION) / K_PRECISION,
		),
	);

	return {
		precisionAtK: avg(perQuery.map((q) => q.precision)),
		maxAchievablePrecisionAtK,
		recallAtK: avg(perQuery.map((q) => q.recall)),
		mrr: avg(perQuery.map((q) => q.rr)),
		kPrecision: K_PRECISION,
		kRecall: K_RECALL,
		numQueries: QUERIES.length,
		numMemories: CORPUS.length,
		usingRealEmbeddings: embed.constructor.name !== "FakeEmbeddingAdapter",
		perQuery,
	};
}

function avg(nums: number[]): number {
	return nums.length > 0 ? nums.reduce((s, n) => s + n, 0) / nums.length : 0;
}
