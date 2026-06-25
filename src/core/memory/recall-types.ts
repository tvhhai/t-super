import type { Actor, MemoryType, Scope } from "../types";

export interface RecallRequest {
	tenantId: string;
	actor: Actor;
	query: string;
	scope?: Scope;
	types?: MemoryType[];
	candidateK?: number;
}

export interface HybridRecallRequest extends RecallRequest {
	topK?: number;
	rrfK?: number;
	weightByConfidence?: boolean;
}

export interface RecalledMemory {
	id: string;
	type: string;
	title: string | null;
	content: string;
	sensitivity: string;
	reviewState: string;
	scopeSpecificity: number;
	distance: number;
	confidence: number | null;
	importance: number | null;
}

export interface RecalledMemoryHybrid extends RecalledMemory {
	rrfScore: number;
	finalScore: number;
	ftsRank: number | null;
	vecRank: number | null;
}
