/**
 * Integration tests that verify the JWT-derived actor overrides the body actor.
 *
 * These tests exist to catch the class of bug where the server accepts a verified
 * token but still uses body.actor for roles / tenant / identity (C1).
 */
import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { makeTestDb } from "./helpers/db";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { createApp } from "../src/server";
import { signJwt } from "../src/middleware/auth";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";

const SECRET = "test-jwt-enforcement-secret";
const TENANT = "t-jwt-enforcement";
const embed = new FakeEmbeddingAdapter();

let db: PostgresJsDatabase<any>;
let queryClient: any;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
	({ db, queryClient } = await makeTestDb());
	app = createApp(db, embed, undefined, SECRET, false);
});

afterAll(async () => {
	await queryClient.end();
});

function post(path: string, body: unknown, token?: string) {
	return app.request(path, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			...(token ? { Authorization: `Bearer ${token}` } : {}),
		},
		body: JSON.stringify(body),
	});
}

// ── Identity / tenant binding ──────────────────────────────────────────────

describe("JWT actor overrides body actor", () => {
	test("createdBy is taken from JWT sub, not body userId", async () => {
		const token = signJwt(
			{ sub: "jwt-user", tenantId: TENANT, roles: ["member"] },
			SECRET,
		);

		const res = await post(
			"/memories",
			{
				tenantId: TENANT,
				type: "knowledge",
				content: "JWT actor test: createdBy must be jwt-user",
				sensitivity: "internal",
				sourceType: "manual",
				scope: {},
				actor: {
					userId: "body-user",
					roles: ["member"],
					teamIds: [],
					clearance: "internal",
				},
			},
			token,
		);
		expect(res.status).toBe(201);
		const { id } = (await res.json()) as { id: string };

		const [row] = (await db.execute(
			sql`SELECT created_by FROM memories WHERE id = ${id}`,
		)) as unknown as Array<{ created_by: string }>;

		expect(row!.created_by).toBe("jwt-user");
	});

	test("JWT tenantId overrides body tenantId — memory is stored under JWT tenant", async () => {
		const token = signJwt(
			{ sub: "u-tenant", tenantId: TENANT, roles: ["member"] },
			SECRET,
		);

		const res = await post(
			"/memories",
			{
				tenantId: "attacker-tenant",
				type: "knowledge",
				content: "JWT tenant override test",
				sensitivity: "internal",
				sourceType: "manual",
				scope: {},
				actor: {
					userId: "u-tenant",
					roles: ["member"],
					teamIds: [],
					clearance: "internal",
				},
			},
			token,
		);
		expect(res.status).toBe(201);
		const { id } = (await res.json()) as { id: string };

		const [row] = (await db.execute(
			sql`SELECT tenant_id FROM memories WHERE id = ${id}`,
		)) as unknown as Array<{ tenant_id: string }>;

		expect(row!.tenant_id).toBe(TENANT);
	});
});

// ── Role enforcement — body roles must not bypass JWT roles ───────────────

describe("Role enforcement — JWT roles govern access", () => {
	test("token with no roles cannot approve even with body roles:[admin]", async () => {
		// Create a memory first (no token needed for write without requireJwt)
		const writeRes = await post("/memories", {
			tenantId: TENANT,
			type: "knowledge",
			content: "Memory to approve — role bypass test " + Math.random(),
			sensitivity: "internal",
			sourceType: "manual",
			scope: {},
			actor: {
				userId: "setup",
				roles: ["admin"],
				teamIds: [],
				clearance: "internal",
			},
		});
		expect(writeRes.status).toBe(201);
		const { id } = (await writeRes.json()) as { id: string };

		// Dispute to put it in needs_review
		await post(`/memories/${id}/dispute`, {
			tenantId: TENANT,
			reason: "setup",
			actor: {
				userId: "setup",
				roles: ["admin"],
				teamIds: [],
				clearance: "internal",
			},
		});

		// Token has no roles — body claims admin
		const weakToken = signJwt(
			{ sub: "u-norole", tenantId: TENANT, roles: [] },
			SECRET,
		);

		const res = await post(
			`/memories/${id}/approve`,
			{
				tenantId: TENANT,
				actor: {
					userId: "u-norole",
					roles: ["admin"],
					teamIds: [],
					clearance: "internal",
				},
			},
			weakToken,
		);
		expect(res.status).toBe(403);
	});

	test("token with admin role can approve even with body roles:[]", async () => {
		const writeRes = await post("/memories", {
			tenantId: TENANT,
			type: "knowledge",
			content: "Memory to approve — role permit test " + Math.random(),
			sensitivity: "internal",
			sourceType: "manual",
			scope: { orgId: "org1" },
			visibility: "organization",
			actor: {
				userId: "setup2",
				roles: [],
				teamIds: [],
				clearance: "internal",
			},
		});
		expect(writeRes.status).toBe(201);
		const { id } = (await writeRes.json()) as { id: string };

		await post(`/memories/${id}/dispute`, {
			tenantId: TENANT,
			reason: "setup",
			actor: {
				userId: "setup2",
				roles: ["admin"],
				teamIds: [],
				clearance: "internal",
			},
		});

		const adminToken = signJwt(
			{ sub: "u-admin", tenantId: TENANT, roles: ["admin"] },
			SECRET,
		);

		const res = await post(
			`/memories/${id}/approve`,
			{
				tenantId: TENANT,
				actor: {
					userId: "u-admin",
					roles: [],
					teamIds: [],
					clearance: "internal",
				},
			},
			adminToken,
		);
		expect(res.status).toBe(200);
	});

	test("no token and body roles:[admin] can still approve when requireJwt=false (backward-compat)", async () => {
		const writeRes = await post("/memories", {
			tenantId: TENANT,
			type: "knowledge",
			content: "Backward-compat approve test " + Math.random(),
			sensitivity: "internal",
			sourceType: "manual",
			scope: { orgId: "org1" },
			visibility: "organization",
			actor: {
				userId: "bc-setup",
				roles: ["admin"],
				teamIds: [],
				clearance: "internal",
			},
		});
		expect(writeRes.status).toBe(201);
		const { id } = (await writeRes.json()) as { id: string };

		await post(`/memories/${id}/dispute`, {
			tenantId: TENANT,
			reason: "setup",
			actor: {
				userId: "bc-setup",
				roles: ["admin"],
				teamIds: [],
				clearance: "internal",
			},
		});

		// No token — body claims admin — should work in backward-compat mode
		const res = await post(`/memories/${id}/approve`, {
			tenantId: TENANT,
			actor: {
				userId: "bc-setup",
				roles: ["admin"],
				teamIds: [],
				clearance: "internal",
			},
		});
		expect(res.status).toBe(200);
	});
});

// ── requireJwt=true enforcement ───────────────────────────────────────────

describe("requireJwt=true — missing token returns 401", () => {
	let strictApp: ReturnType<typeof createApp>;

	beforeAll(async () => {
		strictApp = createApp(db, embed, undefined, SECRET, true);
	});

	test("POST /memories without token → 401", async () => {
		const res = await strictApp.request("/memories", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				type: "knowledge",
				content: "Should not be stored",
				sensitivity: "internal",
				sourceType: "manual",
				scope: {},
				actor: {
					userId: "u1",
					roles: ["admin"],
					teamIds: [],
					clearance: "internal",
				},
			}),
		});
		expect(res.status).toBe(401);
	});

	test("POST /memories/review without token → 401", async () => {
		const res = await strictApp.request("/memories/review", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				actor: {
					userId: "u1",
					roles: ["admin"],
					teamIds: [],
					clearance: "internal",
				},
			}),
		});
		expect(res.status).toBe(401);
	});

	test("POST /stats without token → 401", async () => {
		const res = await strictApp.request("/stats", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				actor: {
					userId: "u1",
					roles: ["admin"],
					teamIds: [],
					clearance: "internal",
				},
			}),
		});
		expect(res.status).toBe(401);
	});

	test("valid token gets through on requireJwt=true", async () => {
		// Production posture (requireJwt=true) requires an exp claim — non-expiring tokens are rejected.
		const token = signJwt(
			{
				sub: "u-strict",
				tenantId: TENANT,
				roles: ["admin"],
				exp: Math.floor(Date.now() / 1000) + 3600,
			},
			SECRET,
		);
		const res = await strictApp.request("/stats", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Authorization: `Bearer ${token}`,
			},
			body: JSON.stringify({
				tenantId: TENANT,
				actor: {
					userId: "u-strict",
					roles: ["admin"],
					teamIds: [],
					clearance: "internal",
				},
			}),
		});
		expect(res.status).toBe(200);
	});

	test("non-expiring token (no exp) is rejected on requireJwt=true", async () => {
		const token = signJwt(
			{ sub: "u-strict", tenantId: TENANT, roles: ["admin"] },
			SECRET,
		);
		const res = await strictApp.request("/stats", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Authorization: `Bearer ${token}`,
			},
			body: JSON.stringify({
				tenantId: TENANT,
				actor: {
					userId: "u-strict",
					roles: ["admin"],
					teamIds: [],
					clearance: "internal",
				},
			}),
		});
		expect(res.status).toBe(401);
		const body = (await res.json()) as any;
		expect(body.error).toBe("UNAUTHORIZED");
	});
});

// ── Role gate — HTTP layer ─────────────────────────────────────────────────

describe("Role gate — HTTP 403 on missing role (no JWT)", () => {
	test("non-reviewer actor cannot list review queue", async () => {
		const res = await post("/memories/review", {
			tenantId: TENANT,
			actor: {
				userId: "plain",
				roles: ["member"],
				teamIds: [],
				clearance: "internal",
			},
		});
		expect(res.status).toBe(403);
	});

	test("non-reviewer actor cannot access stats", async () => {
		const res = await post("/stats", {
			tenantId: TENANT,
			actor: {
				userId: "plain",
				roles: ["member"],
				teamIds: [],
				clearance: "internal",
			},
		});
		expect(res.status).toBe(403);
	});

	test("non-reviewer member can call provenance but gets null for private memories", async () => {
		// Provenance has no role gate — visibility filtering handles access.
		// A private memory owned by another user returns { memory: null, auditTrail: [] }.
		const writeRes = await post("/memories", {
			tenantId: TENANT,
			type: "knowledge",
			content: "Provenance visibility test " + Math.random(),
			sensitivity: "internal",
			sourceType: "manual",
			scope: {},
			visibility: "private",
			actor: {
				userId: "owner-user",
				roles: ["member"],
				teamIds: [],
				clearance: "internal",
			},
		});
		const { id } = (await writeRes.json()) as { id: string };

		// Different user — should get 200 with null memory (visibility blocks it)
		const res = await post(`/memories/${id}/provenance`, {
			tenantId: TENANT,
			actor: {
				userId: "other-user",
				roles: ["member"],
				teamIds: [],
				clearance: "internal",
			},
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as {
			memory: unknown;
			auditTrail: unknown[];
		};
		expect(body.memory).toBeNull();
	});

	test("reviewer role can see provenance of organization-scoped memory", async () => {
		const writeRes = await post("/memories", {
			tenantId: TENANT,
			type: "knowledge",
			content: "Provenance reviewer test " + Math.random(),
			sensitivity: "internal",
			sourceType: "manual",
			scope: { orgId: "org1" },
			visibility: "organization",
			actor: {
				userId: "setup4",
				roles: ["reviewer"],
				teamIds: [],
				clearance: "internal",
			},
		});
		const { id } = (await writeRes.json()) as { id: string };

		const res = await post(`/memories/${id}/provenance`, {
			tenantId: TENANT,
			actor: {
				userId: "setup4",
				roles: ["reviewer"],
				teamIds: [],
				clearance: "internal",
			},
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as {
			memory: unknown;
			auditTrail: unknown[];
		};
		expect(body.memory).not.toBeNull();
		expect(Array.isArray(body.auditTrail)).toBe(true);
	});
});
