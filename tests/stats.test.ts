import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { sql } from "drizzle-orm";
import { makeDb } from "../src/db/client";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { remember } from "../src/core/memory/remember";
import { getTenantStats } from "../src/core/stats";
import type { Actor } from "../src/core/types";

const { db } = makeDb(process.env["DATABASE_URL"]!);
const embed = new FakeEmbeddingAdapter();
const TENANT = `test-stats-${Date.now()}`;

const ADMIN: Actor = {
	userId: "admin1",
	roles: ["admin"],
	teamIds: [],
	clearance: "restricted",
};
const LIMITED: Actor = {
	userId: "user1",
	roles: [],
	teamIds: [],
	clearance: "internal",
};

const SCOPE = {};

beforeAll(async () => {
	await remember(db, embed, {
		tenantId: TENANT,
		type: "knowledge",
		content: "Alpha public fact",
		sourceType: "manual",
		createdBy: "admin1",
		sensitivity: "public",
		scope: SCOPE,
	});
	await remember(db, embed, {
		tenantId: TENANT,
		type: "knowledge",
		content: "Beta internal fact",
		sourceType: "manual",
		createdBy: "admin1",
		sensitivity: "internal",
		scope: SCOPE,
		confidence: 0.2,
	});
	await remember(db, embed, {
		tenantId: TENANT,
		type: "decision",
		content: "High confidence call",
		sourceType: "manual",
		createdBy: "admin1",
		sensitivity: "internal",
		scope: SCOPE,
		confidence: 0.9,
		importance: 0.8,
	});
	await remember(db, embed, {
		tenantId: TENANT,
		type: "entity",
		content: "Restricted entity",
		sourceType: "manual",
		createdBy: "admin1",
		sensitivity: "restricted",
		scope: SCOPE,
	});
});

afterAll(async () => {
	await db.execute(sql`DELETE FROM memories WHERE tenant_id = ${TENANT}`);
});

describe("getTenantStats", () => {
	it("admin sees all 4 memories", async () => {
		const stats = await getTenantStats(db, { tenantId: TENANT, actor: ADMIN });
		expect(stats.total).toBe(4);
		expect(stats.tenantId).toBe(TENANT);
	});

	it("limited actor (internal clearance) sees 3 — restricted excluded", async () => {
		const stats = await getTenantStats(db, {
			tenantId: TENANT,
			actor: LIMITED,
		});
		expect(stats.total).toBe(3);
		expect(stats.bySensitivity["restricted"]).toBeUndefined();
	});

	it("byType breakdown is correct", async () => {
		const stats = await getTenantStats(db, { tenantId: TENANT, actor: ADMIN });
		expect(stats.byType["knowledge"]).toBe(2);
		expect(stats.byType["decision"]).toBe(1);
		expect(stats.byType["entity"]).toBe(1);
	});

	it("bySensitivity breakdown is correct", async () => {
		const stats = await getTenantStats(db, { tenantId: TENANT, actor: ADMIN });
		expect(stats.bySensitivity["public"]).toBe(1);
		expect(stats.bySensitivity["internal"]).toBe(2); // Beta + High confidence call
		expect(stats.bySensitivity["restricted"]).toBe(1);
	});

	it("confidence distribution: null, low, high buckets correct", async () => {
		const stats = await getTenantStats(db, { tenantId: TENANT, actor: ADMIN });
		const dist = stats.confidenceDistribution;
		// Alpha (no confidence), Restricted entity (no confidence) → nullCount 2
		expect(dist.nullCount).toBe(2);
		// Beta 0.2 → low
		expect(dist.low).toBe(1);
		// Decision 0.9 → high
		expect(dist.high).toBe(1);
		expect(dist.mean).toBeTypeOf("number");
	});

	it("byStatus shows active memories", async () => {
		const stats = await getTenantStats(db, { tenantId: TENANT, actor: ADMIN });
		expect(stats.byStatus["active"]).toBeGreaterThanOrEqual(4);
	});

	it("returns empty stats for unknown tenant", async () => {
		const stats = await getTenantStats(db, {
			tenantId: "nonexistent-tenant-xyz",
			actor: ADMIN,
		});
		expect(stats.total).toBe(0);
		expect(stats.confidenceDistribution.mean).toBeNull();
	});
});
