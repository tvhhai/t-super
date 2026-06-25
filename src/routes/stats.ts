import { Hono } from "hono";
import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { resolveActor, assertRole } from "../middleware/auth";
import { getTenantStats } from "../core/stats";
import { StatsQuerySchema, AuditLogQuerySchema } from "../core/schemas";
import { validate } from "./utils";

export function createStatsRoutes(db: PostgresJsDatabase<any>): Hono {
	const app = new Hono();

	app.post("/stats", validate(StatsQuerySchema), async (c) => {
		const q = c.req.valid("json");
		const { actor, tenantId } = resolveActor(c, q);
		assertRole(actor, "reviewer", "admin");
		return c.json(await getTenantStats(db, { ...q, actor, tenantId }));
	});

	app.post("/audit-log", validate(AuditLogQuerySchema), async (c) => {
		const q = c.req.valid("json");
		const { actor, tenantId } = resolveActor(c, q);
		assertRole(actor, "reviewer", "admin");
		const limit = q.limit ?? 50;
		const offset = q.offset ?? 0;
		const [entries, countRows] = await Promise.all([
			db.execute(sql`
        SELECT a.id::text, a.actor_id, a.action, a.memory_id::text,
               m.title AS memory_title, a.detail, a.created_at
        FROM audit_log a
        LEFT JOIN memories m ON m.id = a.memory_id AND m.tenant_id = ${tenantId}
        WHERE a.tenant_id = ${tenantId}
        ORDER BY a.created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `),
			db.execute(
				sql`SELECT count(*)::int AS total FROM audit_log WHERE tenant_id = ${tenantId}`,
			),
		]);
		return c.json({
			entries: entries.map((r: any) => ({
				id: r.id,
				actorId: r.actor_id,
				action: r.action,
				memoryId: r.memory_id,
				memoryTitle: r.memory_title,
				detail: r.detail,
				createdAt: r.created_at,
			})),
			total: Number((countRows[0] as any).total),
		});
	});

	return app;
}
