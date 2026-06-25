import type { RecalledMemory, RecalledMemoryHybrid } from "./recall-types";

type Row = Record<string, unknown>;

export function mapRecalledMemory(r: Row): RecalledMemory {
	return {
		id: r["id"] as string,
		type: r["type"] as string,
		title: (r["title"] ?? null) as string | null,
		content: r["content"] as string,
		sensitivity: r["sensitivity"] as string,
		reviewState: r["review_state"] as string,
		scopeSpecificity: Number(r["scope_specificity"]),
		distance: Number(r["distance"]),
		confidence: r["confidence"] != null ? Number(r["confidence"]) : null,
		importance: r["importance"] != null ? Number(r["importance"]) : null,
	};
}

export function mapHybridMemory(r: Row): RecalledMemoryHybrid {
	return {
		...mapRecalledMemory(r),
		distance: r["distance"] != null ? Number(r["distance"]) : 0,
		rrfScore: Number(r["rrf_score"]),
		finalScore: Number(r["final_score"]),
		ftsRank: r["fts_rank"] != null ? Number(r["fts_rank"]) : null,
		vecRank: r["vec_rank"] != null ? Number(r["vec_rank"]) : null,
	};
}
