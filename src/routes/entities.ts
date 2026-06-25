import { Hono } from "hono";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { resolveActor } from "../middleware/auth";
import { getMemoriesByEntity } from "../core/memory/entity";
import { EntityQuerySchema } from "../core/schemas";
import { validate } from "./utils";

export function createEntityRoutes(db: PostgresJsDatabase<any>): Hono {
	const app = new Hono();

	app.post("/entities/recall", validate(EntityQuerySchema), async (c) => {
		const q = c.req.valid("json");
		const { actor, tenantId } = resolveActor(c, q);
		return c.json(await getMemoriesByEntity(db, { ...q, actor, tenantId }));
	});

	return app;
}
