import type { MiddlewareHandler } from "hono";
import { apiErr } from "../core/errors";

const UUID_RE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validates that the named route parameter is a well-formed UUID.
 * Returns 400 VALIDATION_ERROR before the request reaches any DB cast.
 * Mount per-route: app.use("/memories/:id/*", validateUuidParam("id"))
 */
export function validateUuidParam(paramName: string): MiddlewareHandler {
	return async (c, next) => {
		const value = c.req.param(paramName);
		if (!value || !UUID_RE.test(value)) {
			return c.json(
				apiErr(
					"VALIDATION_ERROR",
					`Path parameter '${paramName}' must be a valid UUID`,
					400,
				),
				400,
			);
		}
		await next();
	};
}
