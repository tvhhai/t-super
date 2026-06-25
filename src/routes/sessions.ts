import { Hono } from "hono";
import type { EmbeddingAdapter } from "../adapters/embedding";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { LLMAdapter } from "../adapters/llm";
import { apiErr } from "../core/errors";
import { resolveActor } from "../middleware/auth";
import { summarizeSession } from "../core/session/summarize-session";
import { updateWorkflowState } from "../core/session/update-workflow-state";
import {
	SummarizeSessionBodySchema,
	UpdateWorkflowStateBodySchema,
} from "../core/schemas";
import { validate } from "./utils";

export function createSessionRoutes(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	llm?: LLMAdapter,
): Hono {
	const app = new Hono();

	app.post(
		"/sessions/summarize",
		validate(SummarizeSessionBodySchema),
		async (c) => {
			const body = c.req.valid("json");
			const { actor, tenantId } = resolveActor(c, body);
			try {
				return c.json(
					await summarizeSession(db, embed, { ...body, actor, tenantId }, llm),
					201,
				);
			} catch (e: unknown) {
				if ((e as { code?: string }).code === "NOT_FOUND")
					return c.json(
						apiErr("NOT_FOUND", "No memories found for this session", 404),
						404,
					);
				throw e;
			}
		},
	);

	app.put(
		"/workflow-states",
		validate(UpdateWorkflowStateBodySchema),
		async (c) => {
			const body = c.req.valid("json");
			const { actor, tenantId } = resolveActor(c, body);
			const result = await updateWorkflowState(db, {
				...body,
				actor,
				tenantId,
			});
			return c.json(result, result.created ? 201 : 200);
		},
	);

	return app;
}
