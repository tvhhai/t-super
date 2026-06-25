import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { EmbeddingAdapter } from "../../adapters/embedding";
import type { Actor, MemoryType, Scope } from "../types";
import { recallHybrid } from "./recall";

export interface ContextInput {
	tenantId: string;
	actor: Actor;
	query: string;
	scope?: Scope;
	types?: MemoryType[];
	tokenBudget: number;
	candidateK?: number;
}

export interface ContextBundle {
	query: string;
	items: Awaited<ReturnType<typeof recallHybrid>>;
	estimatedTokens: number;
	truncated: boolean;
	tokenBudget: number;
}

// Rough token estimate: 1 token ≈ 4 characters (GPT-4 approximation, sufficient for budget gating).
const CHARS_PER_TOKEN = 4;

export async function assembleContext(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	input: ContextInput,
): Promise<ContextBundle> {
	const candidates = await recallHybrid(db, embed, {
		tenantId: input.tenantId,
		actor: input.actor,
		query: input.query,
		scope: input.scope,
		types: input.types,
		candidateK: input.candidateK,
		weightByConfidence: true, // Stage 4: sort by finalScore (trust + specificity) not raw RRF.
	});

	const budget = input.tokenBudget * CHARS_PER_TOKEN;
	let used = 0;
	const items: typeof candidates = [];

	for (const item of candidates) {
		const itemChars = (item.title?.length ?? 0) + item.content.length;
		if (used + itemChars > budget) break;
		items.push(item);
		used += itemChars;
	}

	return {
		query: input.query,
		items,
		estimatedTokens: Math.ceil(used / CHARS_PER_TOKEN),
		truncated: items.length < candidates.length,
		tokenBudget: input.tokenBudget,
	};
}
