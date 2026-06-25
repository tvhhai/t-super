import type { Context, MiddlewareHandler, Next } from "hono";
import { apiErr } from "../core/errors";

/**
 * A fixed-key (global) rate limiter for pre-auth endpoints like /auth/generate-token.
 * Uses a single shared bucket so cycling tenantIds cannot bypass the limit.
 */
export function globalRateLimit(opts: RateLimitOptions): MiddlewareHandler {
	const { windowMs, maxRequests } = opts;
	let count = 0;
	let resetAt = Date.now() + windowMs;

	return async function globalRateLimitMiddleware(c: Context, next: Next) {
		const now = Date.now();
		if (now >= resetAt) {
			count = 0;
			resetAt = now + windowMs;
		}
		count++;
		c.header("X-RateLimit-Limit", String(maxRequests));
		c.header("X-RateLimit-Remaining", String(Math.max(0, maxRequests - count)));
		c.header("X-RateLimit-Reset", String(Math.ceil(resetAt / 1000)));

		if (count > maxRequests) {
			return c.json(
				apiErr(
					"RATE_LIMITED",
					"Too many auth requests — retry after the reset window",
					429,
				),
				429,
			);
		}
		await next();
	};
}

export interface RateLimitOptions {
	windowMs: number;
	maxRequests: number;
}

interface WindowEntry {
	count: number;
	resetAt: number;
}

const MAX_TENANTS = 10_000;

export function tenantRateLimit(opts: RateLimitOptions): MiddlewareHandler {
	const { windowMs, maxRequests } = opts;
	const windows = new Map<string, WindowEntry>();
	let lastPurge = Date.now();

	return async function rateLimitMiddleware(c: Context, next: Next) {
		const now = Date.now();

		if (now - lastPurge > windowMs) {
			for (const [k, v] of windows) {
				if (v.resetAt <= now) windows.delete(k);
			}
			lastPurge = now;
		}

		// Prefer JWT-verified tenant (set by jwtAuth middleware running before us).
		// Fall back to body tenantId for routes where JWT is optional.
		const jwtTenantId = c.get("jwtTenantId") as string | undefined;
		const key =
			jwtTenantId ??
			(await c.req.raw
				.clone()
				.json()
				.then((b: unknown) =>
					String((b as Record<string, unknown>)?.tenantId ?? "global"),
				)
				.catch(() => "global"));

		// Evict one expired entry when the map is full to bound memory usage.
		if (windows.size >= MAX_TENANTS && !windows.has(key)) {
			for (const [k, v] of windows) {
				if (v.resetAt <= now) {
					windows.delete(k);
					break;
				}
			}
			// If nothing expired, evict the oldest insertion.
			if (windows.size >= MAX_TENANTS) {
				const oldest = windows.keys().next().value;
				if (oldest) windows.delete(oldest);
			}
		}

		let entry = windows.get(key);
		if (!entry || entry.resetAt <= now) {
			entry = { count: 0, resetAt: now + windowMs };
			windows.set(key, entry);
		}

		entry.count++;
		c.header("X-RateLimit-Limit", String(maxRequests));
		c.header(
			"X-RateLimit-Remaining",
			String(Math.max(0, maxRequests - entry.count)),
		);
		c.header("X-RateLimit-Reset", String(Math.ceil(entry.resetAt / 1000)));

		if (entry.count > maxRequests) {
			return c.json(
				apiErr(
					"RATE_LIMITED",
					"Too many requests — slow down and retry after the reset window",
					429,
				),
				429,
			);
		}

		await next();
	};
}
