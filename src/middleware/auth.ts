import { createHmac, timingSafeEqual } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import type { Actor, Sensitivity } from "../core/types";
import { apiErr } from "../core/errors";

interface Gettable {
	get(key: string): unknown;
}

export interface JwtPayload {
	sub: string;
	tenantId: string;
	roles?: string[];
	teamIds?: string[];
	clearance?: Sensitivity;
	exp?: number;
	iat?: number;
}

export class JwtError extends Error {
	constructor(
		public readonly code: "INVALID" | "EXPIRED",
		message: string,
	) {
		super(message);
		this.name = "JwtError";
	}
}

function b64uDecode(s: string): string {
	return Buffer.from(
		s.replace(/-/g, "+").replace(/_/g, "/"),
		"base64",
	).toString("utf8");
}

function b64uEncode(buf: Buffer): string {
	return buf
		.toString("base64")
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=/g, "");
}

export interface VerifyJwtOptions {
	// When true, a token without an `exp` claim is rejected (production posture).
	// Non-expiring tokens cannot be revoked and are a security liability — see ADR-003.
	requireExp?: boolean;
}

export function verifyJwt(
	token: string,
	secret: string,
	opts: VerifyJwtOptions = {},
): JwtPayload {
	const parts = token.split(".");
	if (parts.length !== 3) throw new JwtError("INVALID", "Malformed JWT");
	const headerB64 = parts[0]!;
	const payloadB64 = parts[1]!;
	const sigB64 = parts[2]!;
	const expected = b64uEncode(
		createHmac("sha256", secret).update(`${headerB64}.${payloadB64}`).digest(),
	);
	const sigBuf = Buffer.from(sigB64);
	const expBuf = Buffer.from(expected);
	if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
		throw new JwtError("INVALID", "Invalid signature");
	}
	let payload: JwtPayload;
	try {
		payload = JSON.parse(b64uDecode(payloadB64)) as JwtPayload;
	} catch {
		throw new JwtError("INVALID", "Malformed payload");
	}
	if (!payload.sub || !payload.tenantId)
		throw new JwtError("INVALID", "Missing required claims (sub, tenantId)");
	if (opts.requireExp && payload.exp === undefined) {
		throw new JwtError(
			"INVALID",
			"Token must carry an exp claim (non-expiring tokens are not permitted)",
		);
	}
	if (
		payload.exp !== undefined &&
		Math.floor(Date.now() / 1000) > payload.exp
	) {
		throw new JwtError("EXPIRED", "Token expired");
	}
	return payload;
}

export function signJwt(
	payload: Omit<JwtPayload, "iat">,
	secret: string,
): string {
	const header = b64uEncode(
		Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })),
	);
	const body = b64uEncode(
		Buffer.from(
			JSON.stringify({ ...payload, iat: Math.floor(Date.now() / 1000) }),
		),
	);
	const sig = b64uEncode(
		createHmac("sha256", secret).update(`${header}.${body}`).digest(),
	);
	return `${header}.${body}.${sig}`;
}

// Validates Bearer JWT if present.
// When required=true (REQUIRE_JWT env): no header → 401 instead of fall-through.
// When required=false (default): no header → fall through (body actor used, backward-compatible).
// publicPaths: exact paths that bypass the required check entirely (e.g. bootstrap endpoints).
export function jwtAuth(
	secret: string | undefined,
	required = false,
	publicPaths: string[] = [],
): MiddlewareHandler {
	return async (c, next) => {
		if (publicPaths.includes(c.req.path)) {
			await next();
			return;
		}
		const authHeader = c.req.header("Authorization");
		if (!authHeader?.startsWith("Bearer ")) {
			if (required)
				return c.json(
					apiErr(
						"UNAUTHORIZED",
						"Authorization required — Bearer token missing",
						401,
					),
					401,
				);
			await next();
			return;
		}
		if (!secret) {
			return c.json(
				apiErr(
					"SERVICE_UNAVAILABLE",
					"JWT_SECRET not configured on server",
					500,
				),
				500,
			);
		}
		const token = authHeader.slice(7);
		try {
			// In production posture (required=true) tokens must expire — no non-expiring tokens.
			const p = verifyJwt(token, secret!, { requireExp: required });
			const actor: Actor = {
				userId: p.sub,
				roles: p.roles ?? [],
				teamIds: p.teamIds ?? [],
				clearance: p.clearance ?? "internal",
			};
			c.set("jwtActor", actor);
			c.set("jwtTenantId", p.tenantId);
		} catch (e) {
			if (e instanceof JwtError)
				return c.json(apiErr("UNAUTHORIZED", e.message, 401), 401);
			throw e;
		}
		await next();
	};
}

// Extract JWT actor from context for routes that have no request body (e.g. GET).
// Returns null when no valid JWT is present.
export function resolveJwtActor(
	c: Gettable,
): { actor: Actor; tenantId: string } | null {
	const jwtActor = c.get("jwtActor") as Actor | undefined;
	const jwtTenantId = c.get("jwtTenantId") as string | undefined;
	if (!jwtActor || !jwtTenantId) return null;
	return { actor: jwtActor, tenantId: jwtTenantId };
}

// When a JWT was verified, use its identity; otherwise fall back to body actor (backward-compat).
export function resolveActor(
	c: Gettable,
	body: { actor: Actor; tenantId: string },
): { actor: Actor; tenantId: string } {
	const jwtActor = c.get("jwtActor") as Actor | undefined;
	const jwtTenantId = c.get("jwtTenantId") as string | undefined;
	return {
		actor: jwtActor ?? body.actor,
		tenantId: jwtTenantId ?? body.tenantId,
	};
}

// Throws a FORBIDDEN error if actor lacks all required roles.
export function assertRole(actor: Actor, ...roles: string[]): void {
	if (!roles.some((r) => actor.roles.includes(r))) {
		const err = Object.assign(
			new Error(`Requires one of: ${roles.join(", ")}`),
			{ code: "FORBIDDEN" as const },
		);
		throw err;
	}
}
