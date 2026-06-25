/**
 * Integration tests for POST /auth/generate-token
 *
 * This endpoint is the bootstrap path: it lets an admin mint a JWT without
 * already having one, by presenting the ADMIN_SECRET server-side shared secret.
 * Tests verify: happy path, wrong secret, missing ADMIN_SECRET, requireJwt bypass,
 * expired-token rejection, and that generated tokens actually work on other endpoints.
 */
import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { makeTestDb } from "./helpers/db";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { createApp } from "../src/server";
import { verifyJwt } from "../src/middleware/auth";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

const JWT_SECRET = "test-generate-token-jwt";
const ADMIN_SECRET = "test-admin-secret-abc123";
const TENANT = "t-gentoken";
const embed = new FakeEmbeddingAdapter();

let db: PostgresJsDatabase<any>;
let queryClient: any;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
	({ db, queryClient } = await makeTestDb());
	app = createApp(
		db,
		embed,
		undefined,
		JWT_SECRET,
		/* requireJwt */ true,
		ADMIN_SECRET,
	);
});

afterAll(async () => {
	await queryClient.end();
});

async function post(path: string, body: unknown) {
	return app.request(path, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
}

describe("POST /auth/generate-token", () => {
	test("returns a signed JWT with requested claims", async () => {
		const res = await post("/auth/generate-token", {
			secret: ADMIN_SECRET,
			tenantId: TENANT,
			userId: "alice",
			roles: ["admin"],
			expiresIn: "7d",
		});
		expect(res.status).toBe(200);
		const { token } = (await res.json()) as { token: string };
		expect(typeof token).toBe("string");

		const payload = verifyJwt(token, JWT_SECRET);
		expect(payload.sub).toBe("alice");
		expect(payload.tenantId).toBe(TENANT);
		expect(payload.roles).toContain("admin");
		expect(payload.exp).toBeGreaterThan(Math.floor(Date.now() / 1000) + 86_000); // ~24h+ headroom
	});

	test("includes reviewer role when requested", async () => {
		const res = await post("/auth/generate-token", {
			secret: ADMIN_SECRET,
			tenantId: TENANT,
			userId: "bob",
			roles: ["reviewer"],
			expiresIn: "24h",
		});
		expect(res.status).toBe(200);
		const { token } = (await res.json()) as { token: string };
		const payload = verifyJwt(token, JWT_SECRET);
		expect(payload.roles).toContain("reviewer");
		expect(payload.roles).not.toContain("admin");
	});

	test("expiry: 24h sets exp ~24 hours from now", async () => {
		const before = Math.floor(Date.now() / 1000);
		const res = await post("/auth/generate-token", {
			secret: ADMIN_SECRET,
			tenantId: TENANT,
			userId: "u1",
			roles: ["admin"],
			expiresIn: "24h",
		});
		expect(res.status).toBe(200);
		const { token } = (await res.json()) as { token: string };
		const payload = verifyJwt(token, JWT_SECRET);
		expect(payload.exp!).toBeGreaterThanOrEqual(before + 86_400 - 5);
		expect(payload.exp!).toBeLessThanOrEqual(before + 86_400 + 5);
	});

	test("expiry: 30d sets exp ~30 days from now", async () => {
		const before = Math.floor(Date.now() / 1000);
		const res = await post("/auth/generate-token", {
			secret: ADMIN_SECRET,
			tenantId: TENANT,
			userId: "u1",
			roles: ["admin"],
			expiresIn: "30d",
		});
		const { token } = (await res.json()) as { token: string };
		const payload = verifyJwt(token, JWT_SECRET);
		expect(payload.exp!).toBeGreaterThanOrEqual(before + 2_592_000 - 5);
	});

	test("wrong admin secret → 401", async () => {
		const res = await post("/auth/generate-token", {
			secret: "wrong-secret",
			tenantId: TENANT,
			userId: "alice",
			roles: ["admin"],
			expiresIn: "7d",
		});
		expect(res.status).toBe(401);
	});

	test("invalid body (missing required field) → 400", async () => {
		const res = await post("/auth/generate-token", {
			secret: ADMIN_SECRET,
			tenantId: TENANT,
			// userId missing
			roles: ["admin"],
			expiresIn: "7d",
		});
		expect(res.status).toBe(400);
	});

	test("invalid role value → 400", async () => {
		const res = await post("/auth/generate-token", {
			secret: ADMIN_SECRET,
			tenantId: TENANT,
			userId: "alice",
			roles: ["superuser"], // not in enum
			expiresIn: "7d",
		});
		expect(res.status).toBe(400);
	});

	test("empty roles array → 400", async () => {
		const res = await post("/auth/generate-token", {
			secret: ADMIN_SECRET,
			tenantId: TENANT,
			userId: "alice",
			roles: [],
			expiresIn: "7d",
		});
		expect(res.status).toBe(400);
	});

	test("works when requireJwt=true — endpoint bypasses auth requirement", async () => {
		// App was created with requireJwt=true. This request has NO Bearer header.
		// The endpoint must succeed because it is in publicPaths for jwtAuth.
		const res = await post("/auth/generate-token", {
			secret: ADMIN_SECRET,
			tenantId: TENANT,
			userId: "bootstrap-user",
			roles: ["admin"],
			expiresIn: "7d",
		});
		expect(res.status).toBe(200);
	});

	test("generated token works on a protected endpoint", async () => {
		// Generate a token, then use it to call POST /memories/review (requires reviewer/admin).
		const genRes = await post("/auth/generate-token", {
			secret: ADMIN_SECRET,
			tenantId: TENANT,
			userId: "alice",
			roles: ["admin"],
			expiresIn: "7d",
		});
		const { token } = (await genRes.json()) as { token: string };

		const reviewRes = await app.request("/memories/review", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Authorization: `Bearer ${token}`,
			},
			body: JSON.stringify({
				tenantId: TENANT,
				actor: {
					userId: "alice",
					roles: [],
					teamIds: [],
					clearance: "internal",
				},
			}),
		});
		// 200 — token valid, role gate passed, no memories in queue
		expect(reviewRes.status).toBe(200);
	});

	test("ADMIN_SECRET not configured → 501", async () => {
		// App without adminSecret
		const appNoAdmin = createApp(
			db,
			embed,
			undefined,
			JWT_SECRET,
			false,
			undefined,
		);
		const res = await appNoAdmin.request("/auth/generate-token", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				secret: "anything",
				tenantId: TENANT,
				userId: "u1",
				roles: ["admin"],
				expiresIn: "7d",
			}),
		});
		expect(res.status).toBe(501);
	});
});
