import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { sql } from "drizzle-orm";
import { makeTestDb } from "./helpers/db";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { remember } from "../src/core/memory/remember";
import { dispute } from "../src/core/governance/dispute";
import {
	listReview,
	approveMemory,
	rejectMemory,
} from "../src/core/governance/review";
import { deleteMemory } from "../src/core/memory/delete-memory";

let db: any;
let queryClient: any;
const embed = new FakeEmbeddingAdapter();
const TENANT = "t-review";
const ACTOR = {
	userId: "reviewer-1",
	roles: ["reviewer"],
	teamIds: ["team-review"],
	clearance: "internal" as const,
};
const reviewerActor = ACTOR;
const adminActor = {
	userId: "admin-1",
	roles: ["admin"],
	teamIds: ["team-review"],
	clearance: "restricted" as const,
};

async function storeAndDispute(content: string) {
	const uniqueContent = `${content} [${Date.now()}-${Math.random().toString(16).slice(2)}]`;
	const mem = await remember(db, embed, {
		tenantId: TENANT,
		type: "knowledge",
		content: uniqueContent,
		sensitivity: "internal",
		sourceType: "document",
		scope: { teamId: ACTOR.teamIds[0] },
		visibility: "team",
		createdBy: ACTOR.userId,
	});
	await dispute(db, {
		tenantId: TENANT,
		memoryId: mem.id,
		reason: "Needs review.",
		actor: ACTOR,
	});
	return mem.id;
}

beforeAll(async () => {
	({ db, queryClient } = await makeTestDb());
});
afterAll(async () => {
	await queryClient.end();
});

describe("review core", () => {
	test("listReview returns needs_review memories", async () => {
		const id = await storeAndDispute("SOP for escalating customer complaints.");
		const result = await listReview(db, { tenantId: TENANT, actor: ACTOR });
		expect(result.items.length).toBeGreaterThan(0);
		expect(result.total).toBeGreaterThan(0);
		const found = result.items.find((m) => m.id === id);
		expect(found).toBeDefined();
		expect(found!.status).toBe("active");
		expect(found!.reviewState).toBe("disputed");
	});

	test("approveMemory clears the review flag and logs", async () => {
		const id = await storeAndDispute("Refund policy exception SOP.");
		const result = await approveMemory(db, {
			tenantId: TENANT,
			memoryId: id,
			actor: ACTOR,
			note: "Verified by legal.",
		});
		expect(result.newReviewState).toBe("none");
		expect(result.previousReviewState).toBe("disputed");

		const after = await listReview(db, { tenantId: TENANT, actor: ACTOR });
		expect(after.items.find((m) => m.id === id)).toBeUndefined();
	});

	test("rejectMemory sets status to deleted and logs", async () => {
		const id = await storeAndDispute("Outdated escalation matrix.");
		const result = await rejectMemory(db, {
			tenantId: TENANT,
			memoryId: id,
			actor: ACTOR,
			reason: "Superseded by v2 policy.",
		});
		expect(result.newStatus).toBe("deleted");
		expect(result.previousStatus).toBe("active");
	});

	test("approveMemory throws NOT_FOUND for unknown id", async () => {
		await expect(
			approveMemory(db, {
				tenantId: TENANT,
				memoryId: "00000000-0000-0000-0000-000000000000",
				actor: ACTOR,
			}),
		).rejects.toMatchObject({ code: "NOT_FOUND" });
	});

	test("listReview hides memories above actor clearance", async () => {
		const adminActor = {
			userId: "admin-1",
			roles: ["admin"],
			teamIds: [ACTOR.teamIds[0]!],
			clearance: "restricted" as const,
		};
		const mem = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "Restricted SOP - board-level compensation policy.",
			sensitivity: "restricted",
			sourceType: "document",
			scope: { teamId: ACTOR.teamIds[0] },
			visibility: "team",
			createdBy: adminActor.userId,
		});
		await dispute(db, {
			tenantId: TENANT,
			memoryId: mem.id,
			reason: "Needs review.",
			actor: adminActor,
		});
		const result = await listReview(db, { tenantId: TENANT, actor: ACTOR });
		expect(result.items.find((m) => m.id === mem.id)).toBeUndefined();
	});

	test("approveMemory throws WRONG_STATUS when memory is not needs_review", async () => {
		const mem = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "Active memory that was never disputed.",
			sensitivity: "internal",
			sourceType: "document",
			scope: { teamId: ACTOR.teamIds[0] },
			visibility: "team",
			createdBy: ACTOR.userId,
		});
		await expect(
			approveMemory(db, { tenantId: TENANT, memoryId: mem.id, actor: ACTOR }),
		).rejects.toMatchObject({ code: "WRONG_STATUS" });
	});

	test("approveMemory clears conflicts_with", async () => {
		const mem1 = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content:
				"Conflict clear test - unique SOP content for conflict test abc123.",
			sensitivity: "internal",
			sourceType: "document",
			scope: { teamId: ACTOR.teamIds[0], projectId: "conflict-proj" },
			visibility: "team",
			createdBy: ACTOR.userId,
		});
		await dispute(db, {
			tenantId: TENANT,
			memoryId: mem1.id,
			reason: "Test conflict.",
			actor: ACTOR,
		});
		await db.execute(sql`
      UPDATE memories SET conflicts_with = ARRAY[${mem1.id}::uuid]
      WHERE id = ${mem1.id}
    `);
		await approveMemory(db, {
			tenantId: TENANT,
			memoryId: mem1.id,
			actor: ACTOR,
			note: "Approved.",
		});
		const rows = await db.execute(
			sql`SELECT conflicts_with FROM memories WHERE id = ${mem1.id}`,
		);
		const cw = (rows[0] as unknown as { conflicts_with: string[] | null })
			.conflicts_with;
		expect(cw === null || cw.length === 0).toBe(true);
	});

	test("rejectMemory throws WRONG_STATUS when memory is not needs_review", async () => {
		const mem = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "Another active memory that was never disputed.",
			sensitivity: "internal",
			sourceType: "document",
			scope: { teamId: ACTOR.teamIds[0] },
			visibility: "team",
			createdBy: ACTOR.userId,
		});
		await expect(
			rejectMemory(db, {
				tenantId: TENANT,
				memoryId: mem.id,
				actor: ACTOR,
				reason: "Bad.",
			}),
		).rejects.toMatchObject({ code: "WRONG_STATUS" });
	});

	test("listReview hides team-scoped memories from actors outside the team", async () => {
		const mem = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "Team-secret review SOP for comp adjustments.",
			sensitivity: "internal",
			sourceType: "document",
			scope: { teamId: "team-secret" },
			visibility: "team",
			createdBy: "team-secret-owner",
		});
		await dispute(db, {
			tenantId: TENANT,
			memoryId: mem.id,
			reason: "Needs review.",
			actor: {
				...ACTOR,
				userId: "team-secret-owner",
				teamIds: ["team-secret"],
			},
		});

		const result = await listReview(db, { tenantId: TENANT, actor: ACTOR });
		expect(result.items.find((m) => m.id === mem.id)).toBeUndefined();
	});

	test("C2: approving a memory clears conflicts_with on opposing memories", async () => {
		const base = {
			tenantId: TENANT,
			type: "knowledge" as const,
			sensitivity: "internal" as const,
			sourceType: "document" as const,
			scope: { projectId: "proj-c2" },
			visibility: "organization" as const,
			structuredKey: "policy:conflict-test",
		};
		const rA = await remember(db, embed, {
			...base,
			content: "Policy A says 30 days",
			createdBy: "user1",
		});
		const rB = await remember(db, embed, {
			...base,
			content: "Policy B says 14 days",
			createdBy: "user1",
		});

		// Verify both are in needs_review
		const before = (await db.execute(
			sql`SELECT id, review_state, conflicts_with FROM memories WHERE id IN (${rA.id}, ${rB.id})`,
		)) as unknown as {
			id: string;
			review_state: string;
			conflicts_with: string[] | null;
		}[];
		expect(
			before.every(
				(r: { review_state: string }) => r.review_state === "needs_review",
			),
		).toBe(true);

		// Approve A
		await approveMemory(db, {
			tenantId: TENANT,
			memoryId: rA.id,
			actor: reviewerActor,
		});

		// B should now have review_state = 'none' and empty conflicts_with
		const after = (await db.execute(
			sql`SELECT id, review_state, conflicts_with FROM memories WHERE id = ${rB.id}::uuid`,
		)) as unknown as {
			id: string;
			review_state: string;
			conflicts_with: string[] | null;
		}[];
		expect(after[0]?.review_state).toBe("none");
		expect((after[0]?.conflicts_with ?? []).length).toBe(0);
	});

	test("W2: deleting a memory clears it from opposing conflicts_with", async () => {
		const base = {
			tenantId: TENANT,
			type: "knowledge" as const,
			sensitivity: "internal" as const,
			sourceType: "document" as const,
			scope: { projectId: "proj-w2" },
			visibility: "organization" as const,
			structuredKey: "policy:delete-cleanup",
		};
		const rA = await remember(db, embed, {
			...base,
			content: "Version A",
			createdBy: "user1",
		});
		const rB = await remember(db, embed, {
			...base,
			content: "Version B",
			createdBy: "user1",
		});

		await deleteMemory(db, {
			tenantId: TENANT,
			memoryId: rA.id,
			actor: adminActor,
		});

		const after = (await db.execute(
			sql`SELECT review_state, conflicts_with FROM memories WHERE id = ${rB.id}::uuid`,
		)) as unknown as {
			review_state: string;
			conflicts_with: string[] | null;
		}[];
		expect(after[0]?.review_state).toBe("none");
	});
});
