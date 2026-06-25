import { sql, type SQL } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { EmbeddingAdapter } from "../../adapters/embedding";
import { SENSITIVITY_RANK, type Scope } from "../types";
import { logRecallAccess } from "./recall-access-log";
import { mapHybridMemory, mapRecalledMemory } from "./recall-mappers";
import { executeHybridRecall, executeVectorRecall } from "./recall-queries";
import { memoryTypesLiteral, typesFilter, vectorLiteral } from "./recall-sql";
import type {
	HybridRecallRequest,
	RecalledMemory,
	RecalledMemoryHybrid,
	RecallRequest,
} from "./recall-types";

export type {
	HybridRecallRequest,
	RecalledMemory,
	RecalledMemoryHybrid,
	RecallRequest,
} from "./recall-types";

function recallScope(req: RecallRequest): {
	explicitTeamId: string | undefined;
	scope: Scope;
} {
	const explicitTeamId = req.scope?.teamId;
	return {
		explicitTeamId,
		scope: { ...(req.scope ?? {}), teamId: explicitTeamId },
	};
}

function returnedIds(rows: unknown[]) {
	return (rows as Array<Record<string, unknown>>).map((r) => r["id"] as string);
}

async function tryEmbedQuery(
	embed: EmbeddingAdapter,
	query: string,
): Promise<SQL | null> {
	try {
		const [qvec] = await embed.embed([query]);
		return vectorLiteral(qvec!);
	} catch {
		return null;
	}
}

export async function recall(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	req: RecallRequest,
): Promise<RecalledMemory[]> {
	const [qvec] = await embed.embed([req.query]);
	const { explicitTeamId, scope } = recallScope(req);
	const rows = await executeVectorRecall(
		db,
		req,
		vectorLiteral(qvec!),
		{
			explicitTeamId,
			scope,
			clearance: SENSITIVITY_RANK[req.actor.clearance ?? "internal"],
			typeFilter: typesFilter(memoryTypesLiteral(req.types)),
		},
		req.candidateK ?? 50,
	);

	await logRecallAccess(db, {
		tenantId: req.tenantId,
		actor: req.actor,
		action: "recall",
		query: req.query,
		returnedIds: returnedIds(rows as unknown[]),
		scope,
	});

	return (rows as Array<Record<string, unknown>>).map(mapRecalledMemory);
}

export async function recallHybrid(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	req: HybridRecallRequest,
): Promise<RecalledMemoryHybrid[]> {
	const { explicitTeamId, scope } = recallScope(req);
	const rows = await executeHybridRecall(
		db,
		req,
		await tryEmbedQuery(embed, req.query),
		{
			explicitTeamId,
			scope,
			clearance: SENSITIVITY_RANK[req.actor.clearance ?? "internal"],
			typeFilter: typesFilter(memoryTypesLiteral(req.types)),
		},
		req.candidateK ?? 50,
		req.topK ?? 20,
		req.rrfK ?? 60,
	);

	await logRecallAccess(db, {
		tenantId: req.tenantId,
		actor: req.actor,
		action: "recall_hybrid",
		query: req.query,
		returnedIds: returnedIds(rows as unknown[]),
		scope,
	});

	return (rows as Array<Record<string, unknown>>).map(mapHybridMemory);
}
