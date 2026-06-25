import { Hono } from "hono";
import type { EmbeddingAdapter } from "../adapters/embedding";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { apiErr } from "../core/errors";
import { resolveActor, assertRole } from "../middleware/auth";
import {
	runDemoReset,
	runDemoSeed,
	runStep1,
	runStep2,
	runStep3,
	runStep4,
	runStep5,
	runStep6,
} from "../core/demo-steps";
import { DemoBodySchema } from "../core/schemas";
import { validate } from "./utils";

export function createDemoRoutes(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
): Hono {
	const app = new Hono();

	app.post("/demo/reset", validate(DemoBodySchema), async (c) => {
		const q = c.req.valid("json");
		const { actor, tenantId } = resolveActor(c, q);
		assertRole(actor, "admin");
		return c.json(await runDemoReset(db, tenantId));
	});

	app.post("/demo/seed", validate(DemoBodySchema), async (c) => {
		const q = c.req.valid("json");
		const { actor, tenantId } = resolveActor(c, q);
		assertRole(actor, "admin");
		return c.json(await runDemoSeed(db, embed, tenantId));
	});

	app.post("/demo/step/1", validate(DemoBodySchema), async (c) => {
		const q = c.req.valid("json");
		const { actor, tenantId } = resolveActor(c, q);
		assertRole(actor, "admin");
		return c.json(await runStep1(db, embed, tenantId));
	});

	app.post("/demo/step/2", validate(DemoBodySchema), async (c) => {
		const q = c.req.valid("json");
		const { actor, tenantId } = resolveActor(c, q);
		assertRole(actor, "admin");
		return c.json(await runStep2(db, embed, tenantId));
	});

	app.post("/demo/step/3", validate(DemoBodySchema), async (c) => {
		const q = c.req.valid("json");
		const { actor, tenantId } = resolveActor(c, q);
		assertRole(actor, "admin");
		if (!q.decisionId)
			return c.json(
				apiErr(
					"VALIDATION_ERROR",
					"decisionId is required for this demo step",
					400,
				),
				400,
			);
		return c.json(await runStep3(db, tenantId, q.decisionId));
	});

	app.post("/demo/step/4", validate(DemoBodySchema), async (c) => {
		const q = c.req.valid("json");
		const { actor, tenantId } = resolveActor(c, q);
		assertRole(actor, "admin");
		return c.json(await runStep4(db, embed, tenantId));
	});

	app.post("/demo/step/5", validate(DemoBodySchema), async (c) => {
		const q = c.req.valid("json");
		const { actor, tenantId } = resolveActor(c, q);
		assertRole(actor, "admin");
		if (!q.decisionId)
			return c.json(
				apiErr(
					"VALIDATION_ERROR",
					"decisionId is required for this demo step",
					400,
				),
				400,
			);
		return c.json(await runStep5(db, tenantId, q.decisionId));
	});

	app.post("/demo/step/6", validate(DemoBodySchema), async (c) => {
		const q = c.req.valid("json");
		const { actor, tenantId } = resolveActor(c, q);
		assertRole(actor, "admin");
		if (!q.decisionId)
			return c.json(
				apiErr(
					"VALIDATION_ERROR",
					"decisionId is required for this demo step",
					400,
				),
				400,
			);
		return c.json(await runStep6(db, tenantId, q.decisionId));
	});

	return app;
}
