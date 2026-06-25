import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { Actor } from "./types";
import { SENSITIVITY_RANK } from "./types";

export interface ConfidenceDistribution {
	nullCount: number;
	low: number; // [0, 0.34)
	medium: number; // [0.34, 0.67)
	high: number; // [0.67, 1]
	mean: number | null;
}

export interface TenantStats {
	tenantId: string;
	total: number;
	byStatus: Record<string, number>;
	byReviewState: Record<string, number>;
	byType: Record<string, number>;
	bySensitivity: Record<string, number>;
	confidenceDistribution: ConfidenceDistribution;
}

export async function getTenantStats(
	db: PostgresJsDatabase<any>,
	{ tenantId, actor }: { tenantId: string; actor: Actor },
): Promise<TenantStats> {
	const clearanceRank = SENSITIVITY_RANK[actor.clearance];
	const isAdmin = actor.roles.includes("admin");
	const clearanceSql = isAdmin
		? sql``
		: sql`AND sensitivity_rank <= ${clearanceRank}`;

	const statusRows = await db.execute<{ status: string; cnt: string }>(
		sql`SELECT status, COUNT(*)::text AS cnt FROM memories WHERE tenant_id = ${tenantId} AND status <> 'deleted' ${clearanceSql} GROUP BY status`,
	);

	const reviewRows = await db.execute<{ review_state: string; cnt: string }>(
		sql`SELECT review_state, COUNT(*)::text AS cnt FROM memories WHERE tenant_id = ${tenantId} AND status <> 'deleted' ${clearanceSql} GROUP BY review_state`,
	);

	const typeRows = await db.execute<{ type: string; cnt: string }>(
		sql`SELECT type, COUNT(*)::text AS cnt FROM memories WHERE tenant_id = ${tenantId} AND status <> 'deleted' ${clearanceSql} GROUP BY type`,
	);

	const sensRows = await db.execute<{ sensitivity: string; cnt: string }>(
		sql`SELECT sensitivity, COUNT(*)::text AS cnt FROM memories WHERE tenant_id = ${tenantId} AND status <> 'deleted' ${clearanceSql} GROUP BY sensitivity`,
	);

	const confRow = await db.execute<{
		null_count: string;
		low_count: string;
		med_count: string;
		high_count: string;
		mean_conf: string | null;
	}>(sql`
    SELECT
      COUNT(*) FILTER (WHERE confidence IS NULL)::text AS null_count,
      COUNT(*) FILTER (WHERE confidence >= 0 AND confidence < 0.34)::text AS low_count,
      COUNT(*) FILTER (WHERE confidence >= 0.34 AND confidence < 0.67)::text AS med_count,
      COUNT(*) FILTER (WHERE confidence >= 0.67)::text AS high_count,
      AVG(confidence)::text AS mean_conf
    FROM memories
    WHERE tenant_id = ${tenantId} AND status <> 'deleted' ${clearanceSql}
  `);

	const byStatus: Record<string, number> = {};
	let total = 0;
	for (const r of statusRows) {
		byStatus[r.status] = Number(r.cnt);
		total += Number(r.cnt);
	}

	const byReviewState: Record<string, number> = {};
	for (const r of reviewRows) byReviewState[r.review_state] = Number(r.cnt);

	const byType: Record<string, number> = {};
	for (const r of typeRows) byType[r.type] = Number(r.cnt);

	const bySensitivity: Record<string, number> = {};
	for (const r of sensRows) bySensitivity[r.sensitivity] = Number(r.cnt);

	const c = confRow[0] ?? {
		null_count: "0",
		low_count: "0",
		med_count: "0",
		high_count: "0",
		mean_conf: null,
	};

	return {
		tenantId,
		total,
		byStatus,
		byReviewState,
		byType,
		bySensitivity,
		confidenceDistribution: {
			nullCount: Number(c.null_count),
			low: Number(c.low_count),
			medium: Number(c.med_count),
			high: Number(c.high_count),
			mean:
				c.mean_conf !== null ? Number(Number(c.mean_conf).toFixed(4)) : null,
		},
	};
}
