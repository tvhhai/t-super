import { Hono } from "hono";
import type { EmbeddingAdapter } from "../adapters/embedding";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { apiErr } from "../core/errors";
import { resolveActor } from "../middleware/auth";
import { validateUuidParam } from "../middleware/validate-uuid-param";
import { explainMemory } from "../core/memory/explain";
import { ExplainBodySchema } from "../core/schemas";
import { validate } from "./utils";

export function createExplainRoutes(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
): Hono {
	const app = new Hono();

	app.post(
		"/memories/:id/explain",
		validateUuidParam("id"),
		validate(ExplainBodySchema),
		async (c) => {
			const body = c.req.valid("json");
			const { actor, tenantId } = resolveActor(c, body);
			const result = await explainMemory(db, embed, {
				...body,
				actor,
				tenantId,
				memoryId: c.req.param("id"),
			});
			if (result === null)
				return c.json(apiErr("NOT_FOUND", "Memory not found", 404), 404);
			return c.json(result);
		},
	);

	return app;
}
