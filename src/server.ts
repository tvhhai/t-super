import { Hono } from "hono";
import { serveStatic } from "@hono/node-server/serve-static";
import type { EmbeddingAdapter } from "./adapters/embedding";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { LLMAdapter } from "./adapters/llm";
import { apiErr } from "./core/errors";
import { securityHeaders } from "./middleware/security-headers";
import { tenantRateLimit } from "./middleware/rate-limit";
import { jwtAuth } from "./middleware/auth";
import { createMemoryRoutes } from "./routes/memories";
import { createGovernanceRoutes } from "./routes/governance";
import { createSessionRoutes } from "./routes/sessions";
import { createEntityRoutes } from "./routes/entities";
import { createExplainRoutes } from "./routes/explain";
import { createStatsRoutes } from "./routes/stats";
import { createDemoRoutes } from "./routes/demo";
import { createAuthRoutes } from "./routes/auth";

export function createApp(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	llm?: LLMAdapter,
	jwtSecret?: string,
	requireJwt = false,
	adminSecret?: string,
) {
	const app = new Hono();

	// Security headers on every response (includes X-Request-Id correlation).
	app.use("*", securityHeaders());

	// Static admin UI — must be first so jwtAuth / rate-limit never touch these requests.
	app.use(
		"/admin/*",
		serveStatic({
			root: "./admin/dist",
			rewriteRequestPath: (p) => p.replace(/^\/admin/, ""),
		}),
	);
	app.get("/admin", (c) => c.redirect("/admin/"));

	// JWT validation first so rate-limit can key on the verified tenant from the token.
	app.use("*", jwtAuth(jwtSecret, requireJwt, ["/auth/generate-token"]));
	// 200 req/min per tenant — prefers JWT-verified tenantId, falls back to body tenantId.
	app.use("*", tenantRateLimit({ windowMs: 60_000, maxRequests: 200 }));

	app.route("/", createMemoryRoutes(db, embed));
	app.route("/", createGovernanceRoutes(db));
	app.route("/", createSessionRoutes(db, embed, llm));
	app.route("/", createEntityRoutes(db));
	app.route("/", createExplainRoutes(db, embed));
	app.route("/", createStatsRoutes(db));
	app.route("/", createDemoRoutes(db, embed));
	app.route("/", createAuthRoutes(jwtSecret, adminSecret));

	app.onError((err, c) => {
		const code = (err as { code?: string }).code;
		if (code === "FORBIDDEN")
			return c.json(apiErr("FORBIDDEN", (err as Error).message, 403), 403);
		console.error("[unhandled]", err);
		return c.json(
			apiErr("SERVICE_UNAVAILABLE", "Internal server error", 500),
			500,
		);
	});

	return app;
}
