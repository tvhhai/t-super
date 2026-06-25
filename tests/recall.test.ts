import { sql } from "drizzle-orm";
import { makeTestDb } from "./helpers/db";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { remember } from "../src/core/memory/remember";
import { recall, recallHybrid } from "../src/core/memory/recall";
import { sha256 } from "../src/core/hash";

const embed = new FakeEmbeddingAdapter();
const actor = {
	userId: "u1",
	roles: ["member"],
	teamIds: ["team1"],
	clearance: "internal" as const,
};

test("org-level memory is recalled from a project-scoped request (Rule 1)", async () => {
	const { db, queryClient } = await makeTestDb();
	await remember(db, embed, {
		tenantId: "t1",
		type: "knowledge",
		content: "Company SOP: greet customers warmly",
		sensitivity: "internal",
		sourceType: "manual",
		scope: { orgId: "o1" },
		visibility: "organization",
	});

	const results = await recall(db, embed, {
		tenantId: "t1",
		actor,
		query: "how to greet customers",
		scope: { orgId: "o1", projectId: "acme-website" },
	});
	expect(results.map((r) => r.content)).toContain(
		"Company SOP: greet customers warmly",
	);
	await queryClient.end();
}, 15000);

test("N1: disputed memory still appears in recall results", async () => {
	const { db, queryClient } = await makeTestDb();
	const tenantId = "t-n1-disputed";
	const r = await remember(db, embed, {
		tenantId,
		type: "knowledge",
		content: "Important fact that was disputed",
		sensitivity: "internal",
		sourceType: "manual",
		scope: { orgId: "org1" },
		visibility: "organization",
		createdBy: "user1",
	});

	// Simulate a dispute
	await db.execute(
		sql`UPDATE memories SET review_state = 'disputed' WHERE id = ${r.id}::uuid`,
	);

	const results = await recallHybrid(db, embed, {
		tenantId,
		query: "important fact",
		scope: { orgId: "org1" },
		actor: { userId: "user1", roles: [], teamIds: [], clearance: "internal" },
	});

	const found = results.find((m) => m.id === r.id);
	expect(found).toBeDefined();
	expect(found?.reviewState).toBe("disputed");
	await queryClient.end();
}, 15000);

test("N1: needs_review memory still appears in recall results", async () => {
	const { db, queryClient } = await makeTestDb();
	const tenantId = "t-n1-needs-review";
	const r = await remember(db, embed, {
		tenantId,
		type: "knowledge",
		content: "Contested memory for recall",
		sensitivity: "internal",
		sourceType: "manual",
		scope: { orgId: "org1" },
		visibility: "organization",
		createdBy: "user1",
	});
	await db.execute(
		sql`UPDATE memories SET review_state = 'needs_review' WHERE id = ${r.id}::uuid`,
	);

	const results = await recallHybrid(db, embed, {
		tenantId,
		query: "contested memory",
		scope: { orgId: "org1" },
		actor: { userId: "user1", roles: [], teamIds: [], clearance: "internal" },
	});
	const found = results.find((m) => m.id === r.id);
	expect(found).toBeDefined();
	expect(found?.reviewState).toBe("needs_review");
	await queryClient.end();
}, 15000);

test("recall logs to access_log (hashed query), not audit_log", async () => {
	const { db, queryClient } = await makeTestDb();
	await remember(db, embed, {
		tenantId: "t1",
		type: "knowledge",
		content: "Refund window is 30 days",
		sensitivity: "internal",
		sourceType: "manual",
		scope: { orgId: "o1" },
		visibility: "organization",
	});

	const query = "what is the refund window";
	await recall(db, embed, {
		tenantId: "t1",
		actor,
		query,
		scope: { orgId: "o1" },
	});

	// Access event landed in access_log with the query stored as a hash (never raw text).
	// Filter by the exact query_hash to stay robust against other tests sharing tenant t1.
	const access = (await db.execute(sql`
    SELECT action, query_hash, returned_ids FROM access_log
    WHERE tenant_id = 't1' AND action = 'recall' AND query_hash = ${sha256(query)}
  `)) as unknown as Array<{
		action: string;
		query_hash: string;
		returned_ids: string[] | null;
	}>;
	expect(access.length).toBeGreaterThanOrEqual(1);
	expect(access[0]!.query_hash).not.toContain("refund");
	expect((access[0]!.returned_ids ?? []).length).toBeGreaterThan(0);

	// And recall no longer pollutes the governance audit_log.
	const audit = (await db.execute(sql`
    SELECT count(*)::int AS cnt FROM audit_log WHERE tenant_id = 't1' AND action = 'recall'
  `)) as unknown as Array<{ cnt: number }>;
	expect(Number(audit[0]!.cnt)).toBe(0);

	await queryClient.end();
}, 15000);
