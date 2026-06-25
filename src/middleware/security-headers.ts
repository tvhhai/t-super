import { randomUUID } from "node:crypto";
import type { MiddlewareHandler } from "hono";

export function securityHeaders(): MiddlewareHandler {
	return async (c, next) => {
		const requestId = randomUUID();
		c.set("requestId", requestId);
		await next();
		c.header("X-Content-Type-Options", "nosniff");
		c.header("X-Frame-Options", "DENY");
		c.header("X-Request-Id", requestId);
		c.header(
			"Content-Security-Policy",
			"default-src 'none'; frame-ancestors 'none'",
		);
	};
}
