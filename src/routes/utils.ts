import { zValidator } from "@hono/zod-validator";
import type { ZodType } from "zod";
import { apiErr } from "../core/errors";

export function validate<T extends ZodType>(schema: T) {
	return zValidator("json", schema, (result, c) => {
		if (!result.success) {
			return c.json(
				apiErr("VALIDATION_ERROR", "Request validation failed", 400, {
					issues: result.error.issues.map((i: any) => ({
						path: i.path,
						message: i.message,
					})),
				}),
				400,
			);
		}
	});
}
