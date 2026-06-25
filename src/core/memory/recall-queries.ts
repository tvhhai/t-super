import { sql, type SQL } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { visibilityPermissionSql } from "../permission-sql";
import type { Scope } from "../types";
import { buildTeamFilter } from "./recall-sql";
import type { HybridRecallRequest, RecallRequest } from "./recall-types";

interface RecallSqlContext {
	explicitTeamId: string | undefined;
	scope: Scope;
	clearance: number;
	typeFilter: SQL;
}

export async function executeVectorRecall(
	db: PostgresJsDatabase<any>,
	req: RecallRequest,
	qLiteral: SQL,
	ctx: RecallSqlContext,
	k: number,
) {
	const { explicitTeamId, scope: s, clearance, typeFilter } = ctx;

	return db.execute(sql`
    SELECT m.id, m.type, m.title, m.content, m.sensitivity, m.review_state,
      ( (m.scope_org_id IS NOT NULL)::int + (m.scope_team_id IS NOT NULL)::int
      + (m.scope_project_id IS NOT NULL)::int + (m.scope_workflow_id IS NOT NULL)::int
      ) AS scope_specificity,
      (m.embedding <=> ${qLiteral}) AS distance,
      m.confidence, m.importance
    FROM memories m
    WHERE m.tenant_id = ${req.tenantId}
      AND m.status = 'active'
      AND (m.expires_at IS NULL OR m.expires_at > now())
      AND m.sensitivity_rank <= ${clearance}
      AND (m.scope_org_id      IS NULL OR m.scope_org_id      = ${s.orgId ?? null})
      AND ${buildTeamFilter("m", explicitTeamId, req.actor.teamIds)}
      AND (m.scope_project_id  IS NULL OR m.scope_project_id  = ${s.projectId ?? null})
      AND (m.scope_workflow_id IS NULL OR m.scope_workflow_id = ${s.workflowId ?? null})
      AND (m.scope_user_id     IS NULL OR m.scope_user_id     = ${req.actor.userId})
      AND ${visibilityPermissionSql("m", req.actor)}
      AND ${typeFilter}
    ORDER BY m.embedding <=> ${qLiteral}
    LIMIT ${k}
  `);
}

export async function executeHybridRecall(
	db: PostgresJsDatabase<any>,
	req: HybridRecallRequest,
	qLiteral: SQL | null,
	ctx: RecallSqlContext,
	k: number,
	topK: number,
	rrfK: number,
) {
	return qLiteral
		? executeHybridVectorRecall(db, req, qLiteral, ctx, k, topK, rrfK)
		: executeHybridFtsRecall(db, req, ctx, topK, rrfK);
}

function executeHybridVectorRecall(
	db: PostgresJsDatabase<any>,
	req: HybridRecallRequest,
	qLiteral: SQL,
	ctx: RecallSqlContext,
	k: number,
	topK: number,
	rrfK: number,
) {
	const { explicitTeamId, scope: s, clearance, typeFilter } = ctx;
	const orderBy = req.weightByConfidence
		? sql.raw("final_score")
		: sql.raw("r.rrf_score");

	return db.execute(sql`
        WITH base AS (
          SELECT m.id, m.type, m.title, m.content, m.sensitivity, m.review_state,
            ( (m.scope_org_id IS NOT NULL)::int + (m.scope_team_id IS NOT NULL)::int
            + (m.scope_project_id IS NOT NULL)::int + (m.scope_workflow_id IS NOT NULL)::int
            ) AS scope_specificity,
            (m.embedding <=> ${qLiteral}) AS distance,
            m.confidence, m.importance,
            ts_rank_cd(to_tsvector('simple', coalesce(m.title,'') || ' ' || m.content), plainto_tsquery('simple', ${req.query})) AS fts_rank_raw
          FROM memories m
          WHERE m.tenant_id = ${req.tenantId}
            AND m.status = 'active'
            AND (m.expires_at IS NULL OR m.expires_at > now())
            AND m.sensitivity_rank <= ${clearance}
            AND (m.scope_org_id      IS NULL OR m.scope_org_id      = ${s.orgId ?? null})
            AND ${buildTeamFilter("m", explicitTeamId, req.actor.teamIds)}
            AND (m.scope_project_id  IS NULL OR m.scope_project_id  = ${s.projectId ?? null})
            AND (m.scope_workflow_id IS NULL OR m.scope_workflow_id = ${s.workflowId ?? null})
            AND (m.scope_user_id     IS NULL OR m.scope_user_id     = ${req.actor.userId})
            AND ${visibilityPermissionSql("m", req.actor)}
            AND ${typeFilter}
        ),
        vec_ranked AS (
          SELECT id, ROW_NUMBER() OVER (ORDER BY distance ASC) AS vec_rank
          FROM base ORDER BY distance ASC LIMIT ${k}
        ),
        fts_ranked AS (
          SELECT id, ROW_NUMBER() OVER (ORDER BY fts_rank_raw DESC) AS fts_rank
          FROM base WHERE fts_rank_raw > 0 ORDER BY fts_rank_raw DESC LIMIT ${k}
        ),
        rrf AS (
          SELECT
            COALESCE(v.id, f.id) AS id,
            COALESCE(1.0 / (${rrfK} + v.vec_rank), 0) + COALESCE(1.0 / (${rrfK} + f.fts_rank), 0) AS rrf_score,
            v.vec_rank,
            f.fts_rank
          FROM vec_ranked v FULL OUTER JOIN fts_ranked f ON v.id = f.id
        )
        SELECT b.id, b.type, b.title, b.content, b.sensitivity, b.review_state, b.scope_specificity, b.distance,
               b.confidence, b.importance,
               r.rrf_score, r.vec_rank, r.fts_rank,
               r.rrf_score * (
                 0.4 + 0.4 * COALESCE(b.confidence::float, 0.7) + 0.2 * COALESCE(b.importance::float, 0.5)
               ) AS final_score
        FROM rrf r JOIN base b ON r.id = b.id
        ORDER BY ${orderBy} DESC
        LIMIT ${topK}
      `);
}

function executeHybridFtsRecall(
	db: PostgresJsDatabase<any>,
	req: HybridRecallRequest,
	ctx: RecallSqlContext,
	topK: number,
	rrfK: number,
) {
	const { explicitTeamId, scope: s, clearance, typeFilter } = ctx;

	return db.execute(sql`
        SELECT m.id, m.type, m.title, m.content, m.sensitivity, m.review_state,
          ( (m.scope_org_id IS NOT NULL)::int + (m.scope_team_id IS NOT NULL)::int
          + (m.scope_project_id IS NOT NULL)::int + (m.scope_workflow_id IS NOT NULL)::int
          ) AS scope_specificity,
          NULL::float AS distance,
          m.confidence, m.importance,
          ts_rank_cd(to_tsvector('simple', coalesce(m.title,'') || ' ' || m.content), plainto_tsquery('simple', ${req.query})) AS fts_rank_raw,
          1.0 / (${rrfK} + ROW_NUMBER() OVER (ORDER BY ts_rank_cd(to_tsvector('simple', coalesce(m.title,'') || ' ' || m.content), plainto_tsquery('simple', ${req.query})) DESC)) AS rrf_score,
          NULL::bigint AS vec_rank,
          ROW_NUMBER() OVER (ORDER BY ts_rank_cd(to_tsvector('simple', coalesce(m.title,'') || ' ' || m.content), plainto_tsquery('simple', ${req.query})) DESC) AS fts_rank,
          1.0 / (${rrfK} + ROW_NUMBER() OVER (ORDER BY ts_rank_cd(to_tsvector('simple', coalesce(m.title,'') || ' ' || m.content), plainto_tsquery('simple', ${req.query})) DESC)) * (
            0.4 + 0.4 * COALESCE(m.confidence::float, 0.7) + 0.2 * COALESCE(m.importance::float, 0.5)
          ) AS final_score
        FROM memories m
        WHERE m.tenant_id = ${req.tenantId}
          AND m.status = 'active'
          AND (m.expires_at IS NULL OR m.expires_at > now())
          AND m.sensitivity_rank <= ${clearance}
          AND (m.scope_org_id      IS NULL OR m.scope_org_id      = ${s.orgId ?? null})
          AND ${buildTeamFilter("m", explicitTeamId, req.actor.teamIds)}
          AND (m.scope_project_id  IS NULL OR m.scope_project_id  = ${s.projectId ?? null})
          AND (m.scope_workflow_id IS NULL OR m.scope_workflow_id = ${s.workflowId ?? null})
          AND (m.scope_user_id     IS NULL OR m.scope_user_id     = ${req.actor.userId})
          AND ${visibilityPermissionSql("m", req.actor)}
          AND ${typeFilter}
          AND to_tsvector('simple', coalesce(m.title,'') || ' ' || m.content) @@ plainto_tsquery('simple', ${req.query})
        ORDER BY fts_rank_raw DESC
        LIMIT ${topK}
      `);
}
