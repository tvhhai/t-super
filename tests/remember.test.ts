import { makeTestDb } from "./helpers/db";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { remember } from "../src/core/memory/remember";
import { recall } from "../src/core/memory/recall";
import { sql } from "drizzle-orm";

const embed = new FakeEmbeddingAdapter();

test("inserts a new memory and returns its id", async () => {
	const { db, queryClient } = await makeTestDb();
	const r = await remember(db, embed, {
		tenantId: "t1",
		type: "knowledge",
		content: "Refund policy is 30 days",
		sensitivity: "internal",
		sourceType: "manual",
		scope: { projectId: "p1" },
	});
	expect(r.id).toBeTruthy();
	expect(r.deduped).toBe(false);
	await queryClient.end();
});

test("re-remembering identical content in same scope dedups (updates, no new row)", async () => {
	const { db, queryClient } = await makeTestDb();
	const input = {
		tenantId: "t1",
		type: "knowledge" as const,
		content: "Refund   policy is 30 DAYS",
		sensitivity: "internal" as const,
		sourceType: "manual" as const,
		scope: { projectId: "p1" },
	};
	const first = await remember(db, embed, input);
	const second = await remember(db, embed, {
		...input,
		content: "refund policy is 30 days",
	});
	expect(second.deduped).toBe(true);
	expect(second.id).toBe(first.id);
	await queryClient.end();
});

test("C1: dedup of a superseded memory reactivates it and makes it recallable", async () => {
	const { db, queryClient } = await makeTestDb();
	const tenantId = "t1";

	// Step 1: Write a memory
	const first = await remember(db, embed, {
		tenantId,
		type: "knowledge",
		content: "The sky is blue",
		sensitivity: "internal",
		sourceType: "manual",
		scope: { orgId: "org1" },
		visibility: "organization",
		createdBy: "user1",
	});
	expect(first.deduped).toBe(false);

	// Step 2: Manually supersede it (simulating what happens during conflict resolution)
	await db.execute(
		sql`UPDATE memories SET status = 'superseded' WHERE id = ${first.id}::uuid`,
	);

	// Step 3: Re-submit identical content — should dedup and reactivate
	const second = await remember(db, embed, {
		tenantId,
		type: "knowledge",
		content: "The sky is blue",
		sensitivity: "internal",
		sourceType: "manual",
		scope: { orgId: "org1" },
		visibility: "organization",
		createdBy: "user1",
	});
	expect(second.deduped).toBe(true);
	expect(second.id).toBe(first.id);

	// Step 4: Must be recallable now
	const results = await recall(db, embed, {
		tenantId,
		query: "sky color",
		scope: { orgId: "org1" },
		actor: { userId: "user1", roles: [], teamIds: [], clearance: "internal" },
	});
	const ids = results.map((r) => r.id);
	expect(ids).toContain(first.id);

	await queryClient.end();
});

test("C6: conflict detection still catches structuredKey conflicts when embedding is NULL", async () => {
	const { db, queryClient } = await makeTestDb();
	const tenantId = "t1";

	// Use ThrowingAdapter to simulate embedding failure
	const throwingEmbed = {
		embed: async () => {
			throw new Error("Gemini down");
		},
	};

	const base = {
		tenantId,
		type: "knowledge" as const,
		sensitivity: "internal" as const,
		sourceType: "document" as const,
		scope: { projectId: "proj1" },
		visibility: "organization" as const,
		structuredKey: "policy:refund",
	};

	const rA = await remember(db, throwingEmbed as any, {
		...base,
		content: "Refund in 30 days",
		createdBy: "u1",
	});
	const rB = await remember(db, throwingEmbed as any, {
		...base,
		content: "Refund in 14 days",
		createdBy: "u1",
	});

	const rows = (await db.execute(
		sql`SELECT id, review_state FROM memories WHERE id IN (${rA.id}::uuid, ${rB.id}::uuid)`,
	)) as unknown as { id: string; review_state: string }[];

	// structuredKey match still fires even with NULL embedding
	const inReview = rows.filter((r) => r.review_state === "needs_review").length;
	expect(inReview).toBeGreaterThan(0);

	await queryClient.end();
});
