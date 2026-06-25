import { Hono } from "hono";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { apiErr } from "../core/errors";
import { resolveActor, assertRole } from "../middleware/auth";
import { validateUuidParam } from "../middleware/validate-uuid-param";
import { dispute } from "../core/governance/dispute";
import {
	listReview,
	approveMemory,
	rejectMemory,
} from "../core/governance/review";
import { getProvenance } from "../core/governance/provenance";
import {
	DisputeBodySchema,
	ReviewQuerySchema,
	ApproveBodySchema,
	RejectBodySchema,
	ProvenanceQuerySchema,
} from "../core/schemas";
import { validate } from "./utils";

export function createGovernanceRoutes(db: PostgresJsDatabase<any>): Hono {
	const app = new Hono();

	app.post(
		"/memories/:id/dispute",
		validateUuidParam("id"),
		validate(DisputeBodySchema),
		async (c) => {
			const body = c.req.valid("json");
			const { actor, tenantId } = resolveActor(c, body);
			try {
				return c.json(
					await dispute(db, {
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

	app.post("/memories/review", validate(ReviewQuerySchema), async (c) => {
		const q = c.req.valid("json");
		const { actor, tenantId } = resolveActor(c, q);
		assertRole(actor, "reviewer", "admin");
		return c.json(await listReview(db, { ...q, actor, tenantId }));
	});

	app.post(
		"/memories/:id/approve",
		validateUuidParam("id"),
		validate(ApproveBodySchema),
		async (c) => {
			const body = c.req.valid("json");
			const { actor, tenantId } = resolveActor(c, body);
			assertRole(actor, "reviewer", "admin");
			try {
				return c.json(
					await approveMemory(db, {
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

	app.post(
		"/memories/:id/reject",
		validateUuidParam("id"),
		validate(RejectBodySchema),
		async (c) => {
			const body = c.req.valid("json");
			const { actor, tenantId } = resolveActor(c, body);
			assertRole(actor, "reviewer", "admin");
			try {
				return c.json(
					await rejectMemory(db, {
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

	app.post(
		"/memories/:id/provenance",
		validateUuidParam("id"),
		validate(ProvenanceQuerySchema),
		async (c) => {
			const q = c.req.valid("json");
			const { actor, tenantId } = resolveActor(c, q);
			return c.json(
				await getProvenance(db, {
					tenantId,
					memoryId: c.req.param("id"),
					actor,
				}),
			);
		},
	);

	return app;
}
