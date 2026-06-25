import { sql } from "drizzle-orm";
import { makeTestDb } from "./helpers/db";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { remember } from "../src/core/memory/remember";

const embed = new FakeEmbeddingAdapter();

const BASE = {
	tenantId: "t-supersede",
	type: "decision" as const,
	sensitivity: "internal" as const,
	sourceType: "manual" as const,
	scope: { projectId: "p1" },
	structuredKey: "refund_policy",
};

test("auto-supersession: higher-confidence memory supersedes all conflicts", async () => {
	const { db, queryClient } = await makeTestDb();

	const old = await remember(db, embed, {
		...BASE,
		content: "Refund policy is 14 days",
		confidence: 0.5,
	});

	// New memory has higher confidence → should auto-supersede, not needs_review
	const newMem = await remember(db, embed, {
		...BASE,
		content: "Refund policy is 30 days",
		confidence: 0.9,
	});

	const [oldRow] = (await db.execute(sql`
    SELECT status, conflicts_with FROM memories WHERE id = ${old.id}
  `)) as unknown as Array<{ status: string; conflicts_with: string[] | null }>;
	const [newRow] = (await db.execute(sql`
    SELECT status, supersedes FROM memories WHERE id = ${newMem.id}
  `)) as unknown as Array<{ status: string; supersedes: string[] | null }>;

	expect(oldRow!.status).toBe("superseded");
	expect(newRow!.status).toBe("active");
	expect(newRow!.supersedes).toContain(old.id);

	await queryClient.end();
});

test("no auto-supersession: equal confidence falls back to needs_review", async () => {
	const { db, queryClient } = await makeTestDb();

	const old = await remember(db, embed, {
		...BASE,
		content: "Refund policy is 14 days",
		confidence: 0.8,
	});
	const newMem = await remember(db, embed, {
		...BASE,
		content: "Refund policy is 30 days",
		confidence: 0.8,
	});

	const [oldRow] = (await db.execute(sql`
    SELECT review_state FROM memories WHERE id = ${old.id}
  `)) as unknown as Array<{ review_state: string }>;
	const [newRow] = (await db.execute(sql`
    SELECT review_state FROM memories WHERE id = ${newMem.id}
  `)) as unknown as Array<{ review_state: string }>;

	expect(oldRow!.review_state).toBe("needs_review");
	expect(newRow!.review_state).toBe("needs_review");

	await queryClient.end();
});

test("no auto-supersession: no confidence on new memory falls back to needs_review", async () => {
	const { db, queryClient } = await makeTestDb();

	await remember(db, embed, {
		...BASE,
		content: "Refund policy is 14 days",
		confidence: 0.9,
	});
	const newMem = await remember(db, embed, {
		...BASE,
		content: "Refund policy is 30 days",
	});

	const [newRow] = (await db.execute(sql`
    SELECT review_state FROM memories WHERE id = ${newMem.id}
  `)) as unknown as Array<{ review_state: string }>;

	expect(newRow!.review_state).toBe("needs_review");
	await queryClient.end();
});

test("no auto-supersession: existing memory with null confidence must NOT be auto-superseded", async () => {
	// A memory without explicit confidence has unknown trust; a low-confidence new memory
	// should not supersede it (trust inversion: null treated as loseable was wrong).
	const { db, queryClient } = await makeTestDb();

	const old = await remember(db, embed, {
		...BASE,
		content: "Refund policy is 14 days",
	});
	// new memory has low confidence — should NOT auto-supersede the null-confidence existing one
	const newMem = await remember(db, embed, {
		...BASE,
		content: "Refund policy is 30 days",
		confidence: 0.3,
	});

	const [oldRow] = (await db.execute(sql`
    SELECT review_state FROM memories WHERE id = ${old.id}
  `)) as unknown as Array<{ review_state: string }>;
	const [newRow] = (await db.execute(sql`
    SELECT review_state FROM memories WHERE id = ${newMem.id}
  `)) as unknown as Array<{ review_state: string }>;

	// Both should be flagged needs_review — not superseded
	expect(oldRow!.review_state).toBe("needs_review");
	expect(newRow!.review_state).toBe("needs_review");

	await queryClient.end();
});

test("supersede audit log entry recorded", async () => {
	const { db, queryClient } = await makeTestDb();

	const old = await remember(db, embed, {
		...BASE,
		content: "Refund policy is 7 days",
		confidence: 0.3,
	});
	const newMem = await remember(db, embed, {
		...BASE,
		content: "Refund policy is 30 days",
		confidence: 0.95,
	});

	const [audit] = (await db.execute(sql`
    SELECT action, memory_id, detail FROM audit_log
    WHERE memory_id = ${newMem.id} AND action = 'supersede'
  `)) as unknown as Array<{
		action: string;
		memory_id: string;
		detail: unknown;
	}>;

	expect(audit).toBeDefined();
	expect(audit!.action).toBe("supersede");
	expect((audit!.detail as { supersedes: string[] }).supersedes).toContain(
		old.id,
	);

	await queryClient.end();
});
