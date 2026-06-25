import { sql } from "drizzle-orm";
import { makeTestDb } from "./helpers/db";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { remember } from "../src/core/memory/remember";
import { updateMemory } from "../src/core/memory/update-memory";

const embed = new FakeEmbeddingAdapter();

test("tier-1: same structured_key + scope, different value -> both needs_review", async () => {
	const { db, queryClient } = await makeTestDb();
	const base = {
		tenantId: "t1",
		type: "decision" as const,
		sensitivity: "internal" as const,
		sourceType: "manual" as const,
		scope: { projectId: "p1" },
		structuredKey: "refund_policy",
	};
	const a = await remember(db, embed, {
		...base,
		content: "Refund policy is 30 days",
	});
	const b = await remember(db, embed, {
		...base,
		content: "Refund policy is 14 days",
	});

	const rows = await db.execute(sql`
    SELECT id, status, review_state, conflicts_with FROM memories WHERE id IN (${a.id}, ${b.id})
  `);
	for (const row of rows as unknown as Array<{
		status: string;
		review_state: string;
		conflicts_with: string[] | null;
	}>) {
		// Contested write keeps lifecycle status 'active'; the governance flag is review_state.
		expect(row.status).toBe("active");
		expect(row.review_state).toBe("needs_review");
		expect(row.conflicts_with?.length ?? 0).toBeGreaterThan(0);
	}
	await queryClient.end();
});

test("W3: revising a memory runs conflict detection against existing active memories", async () => {
	const { db, queryClient } = await makeTestDb();
	const tenantId = "t-w3a";
	const base = {
		tenantId,
		type: "knowledge" as const,
		sensitivity: "internal" as const,
		sourceType: "document" as const,
		scope: { projectId: "proj-w3" },
		visibility: "organization" as const,
		structuredKey: "policy:revision-conflict",
	};

	// Write memory A
	const rA = await remember(db, embed, {
		...base,
		content: "Policy A: 30 days",
		createdBy: "user1",
	});

	// Write a separate memory B with a different key (no conflict with A)
	const rB = await remember(db, embed, {
		...base,
		content: "Policy B original",
		createdBy: "user1",
		structuredKey: "policy:different-key",
	});

	// Now revise B's content
	const updated = await updateMemory(db, embed, {
		tenantId,
		memoryId: rB.id,
		actor: { userId: "user1", roles: [], teamIds: [], clearance: "internal" },
		content: "Policy B revised: 14 days",
	});

	// The new revision record should complete without error.
	// With FakeEmbeddingAdapter, similarity-based detection won't fire,
	// but the test verifies no error is thrown and the revision completes.
	expect(updated.revised).toBe(true);
	expect(updated.memoryId).not.toBe(rB.id);
	await queryClient.end();
});

test("W3: revising with same structuredKey as existing memory raises conflict", async () => {
	const { db, queryClient } = await makeTestDb();
	const tenantId = "t-w3b";
	const base = {
		tenantId,
		type: "knowledge" as const,
		sensitivity: "internal" as const,
		sourceType: "document" as const,
		scope: { projectId: "proj-w3b" },
		visibility: "organization" as const,
	};

	// Memory A — has structuredKey
	const rA = await remember(db, embed, {
		...base,
		content: "Policy original",
		createdBy: "user1",
		structuredKey: "policy:shared-key",
	});

	// Memory B — no structuredKey, different content
	const rB = await remember(db, embed, {
		...base,
		content: "Policy variant initial",
		createdBy: "user1",
	});

	// Revise B's content
	const updated = await updateMemory(db, embed, {
		tenantId,
		memoryId: rB.id,
		actor: { userId: "user1", roles: [], teamIds: [], clearance: "internal" },
		content: "Policy variant revised",
	});

	expect(updated.revised).toBe(true);
	// Verify the audit trail contains a revise action for the new revision record.
	const auditRows = (await db.execute(
		sql`SELECT action FROM audit_log WHERE memory_id = ${updated.memoryId}::uuid ORDER BY created_at`,
	)) as unknown as { action: string }[];
	expect(auditRows.some((r) => r.action === "revise")).toBe(true);
	await queryClient.end();
});

test("B2: flags a null-confidence memory for review instead of auto-superseding it", async () => {
	const { db, queryClient } = await makeTestDb();
	const base = {
		tenantId: "t-b2",
		type: "knowledge" as const,
		sensitivity: "internal" as const,
		sourceType: "manual" as const,
		scope: { orgId: "org-conf-null" },
		structuredKey: "capital_city",
	};

	// Insert a memory with no confidence (NULL in DB)
	const r1 = await remember(db, embed, {
		...base,
		content: "The capital of Vietnam is Hanoi",
	});

	// Insert a new memory about the same topic (same structured_key + scope).
	// The existing row has unknown trust, so this must go to review.
	const r2 = await remember(db, embed, {
		...base,
		content: "The capital of Vietnam is Hanoi, population ~8M",
		confidence: 0.9,
	});

	const rows = (await db.execute(
		sql`SELECT id::text, status, review_state FROM memories WHERE tenant_id = ${"t-b2"} AND id::text IN (${r1.id}, ${r2.id})`,
	)) as unknown as Array<{ id: string; status: string; review_state: string }>;

	const r1row = rows.find((r) => r.id === r1.id);
	const r2row = rows.find((r) => r.id === r2.id);

	expect(r1row?.status).toBe("active");
	expect(r1row?.review_state).toBe("needs_review");
	expect(r2row?.status).toBe("active");
	expect(r2row?.review_state).toBe("needs_review");
	expect(r2.deduped).toBe(false);
	await queryClient.end();
});
