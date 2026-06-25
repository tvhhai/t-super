import { timingSafeEqual, createHash } from "node:crypto";
import { Hono } from "hono";
import { z } from "zod";
import { apiErr } from "../core/errors";
import { signJwt } from "../middleware/auth";
import { globalRateLimit } from "../middleware/rate-limit";
import { validate } from "./utils";

const GenerateTokenBodySchema = z.object({
	secret: z.string().min(1),
	tenantId: z.string().min(1),
	userId: z.string().min(1),
	roles: z.array(z.enum(["admin", "reviewer", "member"])).min(1),
	expiresIn: z.enum(["24h", "7d", "30d"]),
});

const EXPIRY_SECONDS: Record<string, number> = {
	"24h": 86_400,
	"7d": 604_800,
	"30d": 2_592_000,
};

export function createAuthRoutes(
	jwtSecret: string | undefined,
	adminSecret: string | undefined,
): Hono {
	const app = new Hono();

	app.use(
		"/auth/generate-token",
		globalRateLimit({ windowMs: 60_000, maxRequests: 10 }),
	);
	app.post(
		"/auth/generate-token",
		validate(GenerateTokenBodySchema),
		async (c) => {
			if (!adminSecret)
				return c.json(
					apiErr(
						"SERVICE_UNAVAILABLE",
						"ADMIN_SECRET not configured on server",
						501,
					),
					501,
				);
			if (!jwtSecret)
				return c.json(
					apiErr(
						"SERVICE_UNAVAILABLE",
						"JWT_SECRET not configured on server",
						501,
					),
					501,
				);
			const { secret, tenantId, userId, roles, expiresIn } =
				c.req.valid("json");
			const safeCompare = (a: string, b: string) =>
				timingSafeEqual(
					createHash("sha256").update(a).digest(),
					createHash("sha256").update(b).digest(),
				);
			if (!safeCompare(secret, adminSecret!))
				return c.json(apiErr("UNAUTHORIZED", "Invalid admin secret", 401), 401);
			const exp = Math.floor(Date.now() / 1000) + EXPIRY_SECONDS[expiresIn]!;
			const token = signJwt({ sub: userId, tenantId, roles, exp }, jwtSecret);
			return c.json({ token });
		},
	);

	return app;
}
