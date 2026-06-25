import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { makeTestDb } from "./helpers/db";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { createApp } from "../src/server";
import { remember } from "../src/core/memory/remember";
import { signJwt } from "../src/middleware/auth";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

let db: PostgresJsDatabase<any>;
let queryClient: any;
let app: ReturnType<typeof createApp>;

const embed = new FakeEmbeddingAdapter();
const TENANT = "t-crud";
const JWT_SECRET = "test-crud-secret-xyz";
const ACTOR = {
	userId: "u-crud",
	roles: ["admin"],
	teamIds: ["team-crud"],
	clearance: "internal" as const,
};

function authHeader(): { Authorization: string } {
	const token = signJwt(
		{
			sub: ACTOR.userId,
			tenantId: TENANT,
			roles: ACTOR.roles,
			teamIds: ACTOR.teamIds,
			clearance: ACTOR.clearance,
		},
		JWT_SECRET,
	);
	return { Authorization: `Bearer ${token}` };
}

beforeAll(async () => {
	({ db, queryClient } = await makeTestDb());
	app = createApp(db, embed, undefined, JWT_SECRET);
});

afterAll(async () => {
	await queryClient.end();
});

// ── GET /memories/:id ───────────────────────────────────────────────────────

describe("GET /memories/:id", () => {
	test("returns 401 without Bearer token", async () => {
		const res = await app.request(
			"/memories/00000000-0000-0000-0000-000000000001",
		);
		expect(res.status).toBe(401);
		const body = (await res.json()) as any;
		expect(body.error).toBe("UNAUTHORIZED");
	});

	test("returns 404 for non-existent memory", async () => {
		const res = await app.request(
			"/memories/00000000-0000-0000-0000-000000000001",
			{ headers: authHeader() },
		);
		expect(res.status).toBe(404);
		const body = (await res.json()) as any;
		expect(body.error).toBe("NOT_FOUND");
	});

	test("returns full memory detail for existing memory", async () => {
		const created = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "This is a test memory for GET",
			sensitivity: "internal",
			sourceType: "manual",
			scope: { teamId: "team-crud" },
			createdBy: ACTOR.userId,
		});

		const res = await app.request(`/memories/${created.id}`, {
			headers: authHeader(),
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as any;
		expect(body.id).toBe(created.id);
		expect(body.content).toBe("This is a test memory for GET");
		expect(body.embeddingStatus).toBeDefined();
		expect(body.scope).toBeDefined();
	});
});

// ── PATCH /memories/:id ─────────────────────────────────────────────────────

describe("PATCH /memories/:id", () => {
	test("updates title of an existing memory", async () => {
		const created = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "Original content for patch test",
			sensitivity: "internal",
			sourceType: "manual",
			scope: {},
			visibility: "organization",
			createdBy: ACTOR.userId,
		});

		const res = await app.request(`/memories/${created.id}`, {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				actor: ACTOR,
				title: "Updated Title",
			}),
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as any;
		expect(body.memoryId).toBe(created.id);
	});

	test("title-only update is in-place (no revision)", async () => {
		const created = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "In-place metadata update content",
			sensitivity: "internal",
			sourceType: "manual",
			scope: {},
			visibility: "organization",
			createdBy: ACTOR.userId,
		});

		const res = await app.request(`/memories/${created.id}`, {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				actor: ACTOR,
				title: "Relabelled",
			}),
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as any;
		expect(body.memoryId).toBe(created.id);
		expect(body.revised).toBe(false);
	});

	test("content change creates a revision that supersedes the old record", async () => {
		const created = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "Original refund policy is 14 days",
			sensitivity: "internal",
			sourceType: "manual",
			scope: {},
			visibility: "organization",
			createdBy: ACTOR.userId,
		});

		const res = await app.request(`/memories/${created.id}`, {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				actor: ACTOR,
				content: "Updated refund policy is 30 days",
			}),
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as any;
		expect(body.revised).toBe(true);
		expect(body.supersededId).toBe(created.id);
		expect(body.memoryId).not.toBe(created.id);

		// New record is active with the new content.
		const newRes = await app.request(`/memories/${body.memoryId}`, {
			headers: authHeader(),
		});
		expect(newRes.status).toBe(200);
		const newBody = (await newRes.json()) as any;
		expect(newBody.content).toBe("Updated refund policy is 30 days");
		expect(newBody.status).toBe("active");
		expect(newBody.supersedes).toContain(created.id);

		// Old record is superseded.
		const oldRes = await app.request(`/memories/${created.id}`, {
			headers: authHeader(),
		});
		const oldBody = (await oldRes.json()) as any;
		expect(oldBody.status).toBe("superseded");
	});

	test("re-sending identical content is a no-op (no revision)", async () => {
		const created = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "Idempotent content stays one record",
			sensitivity: "internal",
			sourceType: "manual",
			scope: {},
			visibility: "organization",
			createdBy: ACTOR.userId,
		});

		const res = await app.request(`/memories/${created.id}`, {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				actor: ACTOR,
				content: "Idempotent content stays one record",
			}),
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as any;
		expect(body.revised).toBe(false);
		expect(body.memoryId).toBe(created.id);
	});

	test("returns 404 for non-existent memory", async () => {
		const res = await app.request(
			"/memories/00000000-0000-0000-0000-000000000002",
			{
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ tenantId: TENANT, actor: ACTOR, title: "x" }),
			},
		);
		expect(res.status).toBe(404);
		const body = (await res.json()) as any;
		expect(body.error).toBe("NOT_FOUND");
	});
});

// ── DELETE /memories/:id ────────────────────────────────────────────────────

describe("DELETE /memories/:id", () => {
	test("soft-deletes an existing memory", async () => {
		const created = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "Content to be soft-deleted",
			sensitivity: "internal",
			sourceType: "manual",
			scope: {},
			visibility: "organization",
			createdBy: ACTOR.userId,
		});

		const res = await app.request(`/memories/${created.id}`, {
			method: "DELETE",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				actor: ACTOR,
				reason: "test delete",
			}),
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as any;
		expect(body.memoryId).toBe(created.id);
		expect(body.newStatus).toBe("deleted");

		// Verify GET now returns 404
		const getRes = await app.request(`/memories/${created.id}`, {
			headers: authHeader(),
		});
		expect(getRes.status).toBe(404);
	});
});

// ── POST /memories/:id/archive ───────────────────────────────────────────────

describe("POST /memories/:id/archive", () => {
	test("archives an active memory", async () => {
		const created = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "Content to be archived",
			sensitivity: "internal",
			sourceType: "manual",
			scope: {},
			visibility: "organization",
			createdBy: ACTOR.userId,
		});

		const res = await app.request(`/memories/${created.id}/archive`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ tenantId: TENANT, actor: ACTOR }),
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as any;
		expect(body.newStatus).toBe("archived");
	});

	test("returns 409 when archiving a non-active memory", async () => {
		const created = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "Content to be archived twice crud test",
			sensitivity: "internal",
			sourceType: "manual",
			scope: {},
			visibility: "organization",
			createdBy: ACTOR.userId,
		});
		// Archive once
		await app.request(`/memories/${created.id}/archive`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ tenantId: TENANT, actor: ACTOR }),
		});
		// Archive again → should fail
		const res = await app.request(`/memories/${created.id}/archive`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ tenantId: TENANT, actor: ACTOR }),
		});
		expect(res.status).toBe(409);
		const body = (await res.json()) as any;
		expect(body.error).toBe("CONFLICT_DETECTED");
	});
});

// ── POST /memories/batch ─────────────────────────────────────────────────────

describe("POST /memories/batch", () => {
	test("writes multiple memories and returns results", async () => {
		const res = await app.request("/memories/batch", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				actor: ACTOR,
				memories: [
					{
						type: "knowledge",
						content: "Batch memory one crud",
						sensitivity: "internal",
						sourceType: "manual",
						scope: {},
					},
					{
						type: "knowledge",
						content: "Batch memory two crud",
						sensitivity: "internal",
						sourceType: "manual",
						scope: {},
					},
				],
			}),
		});
		expect(res.status).toBe(201);
		const body = (await res.json()) as any;
		expect(body.count).toBe(2);
		expect(Array.isArray(body.results)).toBe(true);
		expect(body.results[0].id).toBeTruthy();
		expect(body.results[0].embeddingStatus).toBeDefined();
	});

	test("returns 400 when memories array is empty", async () => {
		const res = await app.request("/memories/batch", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ tenantId: TENANT, actor: ACTOR, memories: [] }),
		});
		expect(res.status).toBe(400);
	});
});
