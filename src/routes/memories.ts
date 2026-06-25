import { Hono } from "hono";
import type { EmbeddingAdapter } from "../adapters/embedding";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { apiErr } from "../core/errors";
import { resolveActor, resolveJwtActor } from "../middleware/auth";
import { validateUuidParam } from "../middleware/validate-uuid-param";
import { remember } from "../core/memory/remember";
import { recallHybrid } from "../core/memory/recall";
import { getMemoryById } from "../core/memory/get-memory";
import { updateMemory } from "../core/memory/update-memory";
import { deleteMemory } from "../core/memory/delete-memory";
import { archiveMemory } from "../core/memory/archive-memory";
import { assembleContext } from "../core/memory/context";
import {
	RememberBodySchema,
	RecallQuerySchema,
	UpdateMemoryBodySchema,
	DeleteMemoryBodySchema,
	ArchiveBodySchema,
	ContextBodySchema,
	BatchRememberBodySchema,
} from "../core/schemas";
import { validate } from "./utils";

export function createMemoryRoutes(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
): Hono {
	const app = new Hono();

	app.post("/memories", validate(RememberBodySchema), async (c) => {
		const body = c.req.valid("json");
		const { actor, tenantId } = resolveActor(c, body);
		const visibility = body.visibility ?? "team";
		const scope =
			visibility === "team" && !body.scope.teamId && actor.teamIds.length > 0
				? { ...body.scope, teamId: actor.teamIds[0] }
				: body.scope;
		const result = await remember(db, embed, {
			...body,
			tenantId,
			scope,
			createdBy: actor.userId,
			expiresAt: body.expiresAt ? new Date(body.expiresAt) : undefined,
		});
		return c.json(result, result.deduped ? 200 : 201);
	});

	app.get("/memories/:id", validateUuidParam("id"), async (c) => {
		const jwt = resolveJwtActor(c);
		if (!jwt)
			return c.json(
				apiErr(
					"UNAUTHORIZED",
					"Bearer token required for GET /memories/:id",
					401,
				),
				401,
			);
		const result = await getMemoryById(db, {
			tenantId: jwt.tenantId,
			memoryId: c.req.param("id"),
			actor: jwt.actor,
		});
		if (!result)
			return c.json(apiErr("NOT_FOUND", "Memory not found", 404), 404);
		return c.json(result);
	});

	app.patch(
		"/memories/:id",
		validateUuidParam("id"),
		validate(UpdateMemoryBodySchema),
		async (c) => {
			const body = c.req.valid("json");
			const { actor, tenantId } = resolveActor(c, body);
			try {
				return c.json(
					await updateMemory(db, embed, {
						...body,
						actor,
						tenantId,
						memoryId: c.req.param("id"),
					}),
				);
			} catch (e: unknown) {
				if ((e as { code?: string }).code === "NOT_FOUND")
					return c.json(apiErr("NOT_FOUND", "Memory not found", 404), 404);
				throw e;
			}
		},
	);

	app.delete(
		"/memories/:id",
		validateUuidParam("id"),
		validate(DeleteMemoryBodySchema),
		async (c) => {
			const body = c.req.valid("json");
			const { actor, tenantId } = resolveActor(c, body);
			try {
				return c.json(
					await deleteMemory(db, {
						...body,
						actor,
						tenantId,
						memoryId: c.req.param("id"),
					}),
				);
			} catch (e: unknown) {
				if ((e as { code?: string }).code === "NOT_FOUND")
					return c.json(apiErr("NOT_FOUND", "Memory not found", 404), 404);
				throw e;
			}
		},
	);

	app.post("/memories/batch", validate(BatchRememberBodySchema), async (c) => {
		const body = c.req.valid("json");
		const { actor, tenantId } = resolveActor(c, body);
		const results = [];
		for (const m of body.memories) {
			results.push(
				await remember(db, embed, {
					...m,
					tenantId,
					createdBy: actor.userId,
					expiresAt: m.expiresAt ? new Date(m.expiresAt) : undefined,
				}),
			);
		}
		return c.json({ results, count: results.length }, 201);
	});

	app.post("/memories/context", validate(ContextBodySchema), async (c) => {
		const body = c.req.valid("json");
		const { actor, tenantId } = resolveActor(c, body);
		return c.json(
			await assembleContext(db, embed, { ...body, actor, tenantId }),
		);
	});

	app.post("/memories/search", validate(RecallQuerySchema), async (c) => {
		const q = c.req.valid("json");
		const { actor, tenantId } = resolveActor(c, q);
		const results = await recallHybrid(db, embed, { ...q, actor, tenantId });
		return c.json({ results, count: results.length });
	});

	app.post(
		"/memories/:id/archive",
		validateUuidParam("id"),
		validate(ArchiveBodySchema),
		async (c) => {
			const body = c.req.valid("json");
			const { actor, tenantId } = resolveActor(c, body);
			try {
				return c.json(
					await archiveMemory(db, {
						...body,
						actor,
						tenantId,
						memoryId: c.req.param("id"),
					}),
				);
			} catch (e: unknown) {
				const code = (e as { code?: string }).code;
				if (code === "NOT_FOUND")
					return c.json(apiErr("NOT_FOUND", "Memory not found", 404), 404);
				if (code === "WRONG_STATUS")
					return c.json(
						apiErr("CONFLICT_DETECTED", (e as Error).message, 409),
						409,
					);
				throw e;
			}
		},
	);

	return app;
}
