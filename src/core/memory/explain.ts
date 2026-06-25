import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { EmbeddingAdapter } from "../../adapters/embedding";
import { SENSITIVITY_RANK, type Actor } from "../types";
import { visibilityPermissionSql } from "../permission-sql";
import { sha256 } from "../hash";
import type { AuditEntry } from "../governance/provenance";

export interface ExplainInput {
	tenantId: string;
	memoryId: string;
	query: string;
	actor: Actor;
}

export interface RecallSignals {
	vectorDistance: number; // cosine distance [0, 2]; lower = more similar
	semanticSimilarity: number; // (1 - distance/2), range [0, 1]
	ftsRank: number | null; // FTS score; null if no keyword overlap
}

export interface ExplainResult {
	memoryId: string;
	query: string;
	memory: {
		id: string;
		type: string;
		title: string | null;
		content: string;
		sensitivity: string;
		sourceType: string;
		createdBy: string | null;
		createdAt: string;
	};
	recallSignals: RecallSignals;
	auditTrail: AuditEntry[];
	explanation: string;
}

function buildExplanation(
	memory: {
		type: string;
		sourceType: string;
		createdBy: string | null;
		createdAt: string;
	},
	signals: RecallSignals,
): string {
	const pct = Math.round(signals.semanticSimilarity * 100);

	let semanticDesc: string;
	if (signals.vectorDistance < 0.3)
		semanticDesc = `strong semantic similarity (${pct}% match)`;
	else if (signals.vectorDistance < 0.6)
		semanticDesc = `moderate semantic similarity (${pct}% match)`;
	else semanticDesc = `low semantic similarity (${pct}% match)`;

	let keywordDesc: string;
	if (signals.ftsRank != null && signals.ftsRank > 0.05)
		keywordDesc = "and relevant keyword overlap";
	else if (signals.ftsRank != null && signals.ftsRank > 0)
		keywordDesc = "with minor keyword overlap";
	else keywordDesc = "with no keyword match";

	const when = new Date(memory.createdAt).toISOString().split("T")[0];
	const who = memory.createdBy
		? `by ${memory.createdBy}`
		: "by an unknown actor";

	return `This ${memory.type} memory was recalled due to ${semanticDesc} ${keywordDesc}. It was written ${who} on ${when} from a ${memory.sourceType} source.`;
}

export async function explainMemory(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	input: ExplainInput,
): Promise<ExplainResult | null> {
	const clearance = SENSITIVITY_RANK[input.actor.clearance ?? "internal"];

	const [qvec] = await embed.embed([input.query]);
	const qLiteral = sql.raw(`'[${qvec!.join(",")}]'::vector`);

	const memRows = await db.execute(sql`
    SELECT m.id, m.type, m.title, m.content, m.sensitivity, m.source_type,
           m.created_by, m.created_at,
           (m.embedding <=> ${qLiteral}) AS distance,
           ts_rank_cd(
             to_tsvector('simple', coalesce(m.title,'') || ' ' || m.content),
             plainto_tsquery('simple', ${input.query})
           ) AS fts_rank
    FROM memories m
    WHERE m.id = ${input.memoryId}
      AND m.tenant_id = ${input.tenantId}
      AND m.status <> 'deleted'
      AND m.sensitivity_rank <= ${clearance}
      AND ${visibilityPermissionSql("m", input.actor)}
    LIMIT 1
  `);

	if (memRows.length === 0) return null;

	const r = memRows[0] as unknown as {
		id: string;
		type: string;
		title: string | null;
		content: string;
		sensitivity: string;
		source_type: string;
		created_by: string | null;
		created_at: string;
		distance: number;
		fts_rank: number;
	};

	const distance = Number(r.distance);
	const ftsRankRaw = Number(r.fts_rank);

	const memory = {
		id: r.id,
		type: r.type,
		title: r.title,
		content: r.content,
		sensitivity: r.sensitivity,
		sourceType: r.source_type,
		createdBy: r.created_by,
		createdAt: r.created_at,
	};

	const signals: RecallSignals = {
		vectorDistance: distance,
		semanticSimilarity: Math.max(0, Math.min(1, 1 - distance / 2)),
		ftsRank: ftsRankRaw > 0 ? ftsRankRaw : null,
	};

	const auditRows = await db.execute(sql`
    SELECT id::text, actor_id, action, detail, created_at
    FROM audit_log
    WHERE tenant_id = ${input.tenantId} AND memory_id = ${input.memoryId}
    ORDER BY created_at ASC
  `);

	const auditTrail: AuditEntry[] = auditRows.map((row) => {
		const a = row as unknown as {
			id: string;
			actor_id: string | null;
			action: string;
			detail: Record<string, unknown> | null;
			created_at: string;
		};
		return {
			id: a.id,
			actorId: a.actor_id,
			action: a.action,
			detail: a.detail,
			createdAt: a.created_at,
		};
	});

	// Explain is a read/access event → access_log (query hashed for privacy).
	await db.execute(sql`
    INSERT INTO access_log (tenant_id, actor_id, action, query_hash, returned_ids)
    VALUES (${input.tenantId}, ${input.actor.userId}, 'explain', ${sha256(input.query)},
            ARRAY[${input.memoryId}::uuid])
  `);

	return {
		memoryId: input.memoryId,
		query: input.query,
		memory,
		recallSignals: signals,
		auditTrail,
		explanation: buildExplanation(memory, signals),
	};
}
