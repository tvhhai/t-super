import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { makeTestDb } from "./helpers/db";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { remember } from "../src/core/memory/remember";
import { dispute } from "../src/core/governance/dispute";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";

let db: PostgresJsDatabase<any>;
let queryClient: any;

const embed = new FakeEmbeddingAdapter();
const TENANT = "t-dispute";
const ACTOR = {
	userId: "u1",
	roles: ["member"],
	teamIds: [],
	clearance: "internal" as const,
};

beforeAll(async () => {
	({ db, queryClient } = await makeTestDb());
});

afterAll(async () => {
	await queryClient.end();
});

describe("dispute", () => {
	test("marks memory as needs_review and logs audit entry", async () => {
		const { id } = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "The leave policy allows 20 days per year.",
			sensitivity: "internal",
			sourceType: "document",
			scope: {},
			visibility: "organization",
			createdBy: "u1",
		});

		const result = await dispute(db, {
			tenantId: TENANT,
			memoryId: id,
			reason: "This is incorrect.",
			actor: ACTOR,
		});
		expect(result.memoryId).toBe(id);
		expect(result.reviewState).toBe("disputed");

		// Dispute raises the governance flag but leaves lifecycle status intact.
		const rows = await db.execute(
			sql`SELECT status, review_state FROM memories WHERE id = ${id}`,
		);
		expect((rows[0] as any).status).toBe("active");
		expect((rows[0] as any).review_state).toBe("disputed");

		const audit = await db.execute(
			sql`SELECT action, detail FROM audit_log WHERE memory_id = ${id} AND action = 'dispute'`,
		);
		expect(audit.length).toBe(1);
		expect((audit[0] as any).detail.reason).toBe("This is incorrect.");
	});

	test("throws NOT_FOUND for unknown memory", async () => {
		await expect(
			dispute(db, {
				tenantId: TENANT,
				memoryId: "00000000-0000-0000-0000-000000000000",
				reason: "x",
				actor: ACTOR,
			}),
		).rejects.toMatchObject({ code: "NOT_FOUND" });
	});

	test("throws NOT_FOUND when actor clearance is below memory sensitivity", async () => {
		const { id } = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content:
				"Restricted salary band data that low-clearance actors cannot dispute.",
			sensitivity: "restricted",
			sourceType: "document",
			scope: {},
			visibility: "organization",
			createdBy: "admin",
		});

		const lowActor = {
			userId: "low-user",
			roles: ["member"],
			teamIds: [],
			clearance: "internal" as const,
		};
		await expect(
			dispute(db, {
				tenantId: TENANT,
				memoryId: id,
				reason: "seems wrong",
				actor: lowActor,
			}),
		).rejects.toMatchObject({ code: "NOT_FOUND" });
	});

	test("throws NOT_FOUND when actor tries to dispute a private memory owned by someone else", async () => {
		const owner = {
			userId: "owner-z",
			roles: ["member"],
			teamIds: [],
			clearance: "internal" as const,
		};
		const other = {
			userId: "other-z",
			roles: ["member"],
			teamIds: [],
			clearance: "internal" as const,
		};

		const { id } = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "Private note belonging to owner-z only.",
			sensitivity: "internal",
			sourceType: "manual",
			scope: {},
			visibility: "private",
			createdBy: owner.userId,
		});

		await expect(
			dispute(db, {
				tenantId: TENANT,
				memoryId: id,
				reason: "I want to dispute this",
				actor: other,
			}),
		).rejects.toMatchObject({ code: "NOT_FOUND" });
	});

	test("owner can dispute their own private memory", async () => {
		const owner = {
			userId: "owner-self",
			roles: ["member"],
			teamIds: [],
			clearance: "internal" as const,
		};

		const { id } = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "Private note I want to flag for review.",
			sensitivity: "internal",
			sourceType: "manual",
			scope: {},
			visibility: "private",
			createdBy: owner.userId,
		});

		const result = await dispute(db, {
			tenantId: TENANT,
			memoryId: id,
			reason: "Changed my mind.",
			actor: owner,
		});
		expect(result.reviewState).toBe("disputed");
	});
});
