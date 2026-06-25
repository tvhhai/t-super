import { describe, test, expect } from "vitest";
import { Hono } from "hono";
import { tenantRateLimit } from "../src/middleware/rate-limit";

function makeApp(maxRequests: number, windowMs = 60_000) {
	const app = new Hono();
	app.use("*", tenantRateLimit({ windowMs, maxRequests }));
	app.post("/ping", async (c) => {
		const body = await c.req.json();
		return c.json({ tenantId: body.tenantId });
	});
	return app;
}

async function post(app: Hono, tenantId: string) {
	return app.request("/ping", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ tenantId }),
	});
}

describe("tenantRateLimit", () => {
	test("allows requests up to the limit", async () => {
		const app = makeApp(3);
		for (let i = 0; i < 3; i++) {
			const res = await post(app, "tenant-a");
			expect(res.status).toBe(200);
		}
	});

	test("returns 429 after limit is exceeded", async () => {
		const app = makeApp(3);
		for (let i = 0; i < 3; i++) {
			await post(app, "tenant-b");
		}
		const res = await post(app, "tenant-b");
		expect(res.status).toBe(429);
		const body = (await res.json()) as any;
		expect(body.error).toBe("RATE_LIMITED");
		expect(body.message).toMatch(/too many requests/i);
	});

	test("rate limits are per-tenant — one tenant's limit does not affect another", async () => {
		const app = makeApp(2);
		// Exhaust tenant-c
		await post(app, "tenant-c");
		await post(app, "tenant-c");
		const blocked = await post(app, "tenant-c");
		expect(blocked.status).toBe(429);

		// tenant-d is unaffected
		const res = await post(app, "tenant-d");
		expect(res.status).toBe(200);
	});

	test("sets rate limit headers on each response", async () => {
		const app = makeApp(5);
		const res = await post(app, "tenant-e");
		expect(res.headers.get("X-RateLimit-Limit")).toBe("5");
		expect(res.headers.get("X-RateLimit-Remaining")).toBe("4");
		expect(res.headers.get("X-RateLimit-Reset")).toBeTruthy();
	});

	test("remaining header reaches 0 at the limit (not negative)", async () => {
		const app = makeApp(2);
		await post(app, "tenant-f");
		const res = await post(app, "tenant-f");
		expect(res.headers.get("X-RateLimit-Remaining")).toBe("0");
	});

	test("429 response uses standard error envelope", async () => {
		const { Hono } = await import("hono");
		const { tenantRateLimit } = await import("../src/middleware/rate-limit");
		const app = new Hono();
		app.use("*", tenantRateLimit({ windowMs: 60_000, maxRequests: 200 }));
		app.post("/memories/recall", async (c) => c.json({ ok: true }));
		// Flood the global bucket (no tenant body)
		for (let i = 0; i < 201; i++) {
			await app.request("/memories/recall", {
				method: "POST",
				body: JSON.stringify({}),
			});
		}
		const res = await app.request("/memories/recall", {
			method: "POST",
			body: JSON.stringify({}),
		});
		// Standard envelope has { error, message, status }
		const body = await res.json();
		expect(res.status).toBe(429);
		expect(body).toHaveProperty("error");
		expect(body).toHaveProperty("message");
		expect(body).toHaveProperty("status", 429);
	});
});
