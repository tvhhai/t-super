import { createHmac } from "node:crypto";
import { describe, it, expect } from "vitest";
import {
	signJwt,
	verifyJwt,
	JwtError,
	assertRole,
} from "../src/middleware/auth";
import type { Actor } from "../src/core/types";

const SECRET = "test-secret-phase4-abc";

describe("verifyJwt", () => {
	it("returns payload for a valid token", () => {
		const token = signJwt(
			{ sub: "u1", tenantId: "t1", roles: ["admin"] },
			SECRET,
		);
		const payload = verifyJwt(token, SECRET);
		expect(payload.sub).toBe("u1");
		expect(payload.tenantId).toBe("t1");
		expect(payload.roles).toEqual(["admin"]);
	});

	it("includes optional claims when present", () => {
		const token = signJwt(
			{
				sub: "u2",
				tenantId: "t2",
				roles: ["reviewer"],
				teamIds: ["team-a"],
				clearance: "confidential",
			},
			SECRET,
		);
		const payload = verifyJwt(token, SECRET);
		expect(payload.teamIds).toEqual(["team-a"]);
		expect(payload.clearance).toBe("confidential");
	});

	it("throws INVALID for wrong secret", () => {
		const token = signJwt({ sub: "u1", tenantId: "t1" }, SECRET);
		let caught: JwtError | null = null;
		try {
			verifyJwt(token, "wrong-secret");
		} catch (e) {
			caught = e as JwtError;
		}
		expect(caught).toBeInstanceOf(JwtError);
		expect(caught?.code).toBe("INVALID");
	});

	it("throws EXPIRED for expired token", () => {
		const token = signJwt(
			{ sub: "u1", tenantId: "t1", exp: Math.floor(Date.now() / 1000) - 60 },
			SECRET,
		);
		let caught: JwtError | null = null;
		try {
			verifyJwt(token, SECRET);
		} catch (e) {
			caught = e as JwtError;
		}
		expect(caught?.code).toBe("EXPIRED");
	});

	it("throws INVALID for malformed token (wrong segment count)", () => {
		expect(() => verifyJwt("only.two", SECRET)).toThrow(JwtError);
	});

	it("does not expire a token with future exp", () => {
		const token = signJwt(
			{ sub: "u1", tenantId: "t1", exp: Math.floor(Date.now() / 1000) + 3600 },
			SECRET,
		);
		expect(() => verifyJwt(token, SECRET)).not.toThrow();
	});

	it("throws INVALID when sub is missing", () => {
		const header = Buffer.from(
			JSON.stringify({ alg: "HS256", typ: "JWT" }),
		).toString("base64url");
		const body = Buffer.from(JSON.stringify({ tenantId: "t1" })).toString(
			"base64url",
		);
		const sig = createHmac("sha256", SECRET)
			.update(`${header}.${body}`)
			.digest("base64url");
		const token = `${header}.${body}.${sig}`;
		expect(() => verifyJwt(token, SECRET)).toThrow(JwtError);
	});

	it("allows a token without exp by default (dev posture)", () => {
		const token = signJwt({ sub: "u1", tenantId: "t1" }, SECRET);
		expect(() => verifyJwt(token, SECRET)).not.toThrow();
	});

	it("rejects a token without exp when requireExp is set (production posture)", () => {
		const token = signJwt({ sub: "u1", tenantId: "t1" }, SECRET);
		let caught: JwtError | null = null;
		try {
			verifyJwt(token, SECRET, { requireExp: true });
		} catch (e) {
			caught = e as JwtError;
		}
		expect(caught).toBeInstanceOf(JwtError);
		expect(caught?.code).toBe("INVALID");
		expect(caught?.message).toContain("exp");
	});

	it("accepts a token with exp when requireExp is set", () => {
		const token = signJwt(
			{ sub: "u1", tenantId: "t1", exp: Math.floor(Date.now() / 1000) + 3600 },
			SECRET,
		);
		expect(() => verifyJwt(token, SECRET, { requireExp: true })).not.toThrow();
	});
});

describe("assertRole", () => {
	const reviewer: Actor = {
		userId: "r1",
		roles: ["reviewer"],
		teamIds: [],
		clearance: "internal",
	};
	const admin: Actor = {
		userId: "a1",
		roles: ["admin"],
		teamIds: [],
		clearance: "restricted",
	};
	const plain: Actor = {
		userId: "p1",
		roles: [],
		teamIds: [],
		clearance: "public",
	};

	it("passes when actor has the required role", () => {
		expect(() => assertRole(reviewer, "reviewer")).not.toThrow();
		expect(() => assertRole(admin, "admin")).not.toThrow();
	});

	it("passes when actor has any of multiple accepted roles", () => {
		expect(() => assertRole(reviewer, "reviewer", "admin")).not.toThrow();
		expect(() => assertRole(admin, "reviewer", "admin")).not.toThrow();
	});

	it("throws FORBIDDEN when actor has none of the required roles", () => {
		let err: unknown;
		try {
			assertRole(plain, "reviewer", "admin");
		} catch (e) {
			err = e;
		}
		expect((err as { code?: string }).code).toBe("FORBIDDEN");
		expect((err as Error).message).toContain("reviewer");
	});

	it("throws FORBIDDEN for reviewer trying admin-only route", () => {
		let err: unknown;
		try {
			assertRole(reviewer, "admin");
		} catch (e) {
			err = e;
		}
		expect((err as { code?: string }).code).toBe("FORBIDDEN");
	});
});
