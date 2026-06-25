import { makeTestDb } from "./helpers/db";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { remember } from "../src/core/memory/remember";
import { recall } from "../src/core/memory/recall";

const embed = new FakeEmbeddingAdapter();

test("an actor below clearance cannot recall a restricted memory", async () => {
	const { db, queryClient } = await makeTestDb();
	await remember(db, embed, {
		tenantId: "t1",
		type: "knowledge",
		content: "Executive comp plan details",
		sensitivity: "restricted",
		sourceType: "manual",
		scope: { orgId: "o1" },
		visibility: "organization",
	});

	const lowClearance = {
		userId: "u1",
		roles: ["member"],
		teamIds: ["t"],
		clearance: "internal" as const,
	};
	const lowResults = await recall(db, embed, {
		tenantId: "t1",
		actor: lowClearance,
		query: "executive comp plan",
		scope: { orgId: "o1" },
	});
	expect(lowResults.map((r) => r.content)).not.toContain(
		"Executive comp plan details",
	);

	const highClearance = { ...lowClearance, clearance: "restricted" as const };
	const highResults = await recall(db, embed, {
		tenantId: "t1",
		actor: highClearance,
		query: "executive comp plan",
		scope: { orgId: "o1" },
	});
	expect(highResults.map((r) => r.content)).toContain(
		"Executive comp plan details",
	);
	await queryClient.end();
});

test("an actor in another tenant cannot recall the memory at all", async () => {
	const { db, queryClient } = await makeTestDb();
	await remember(db, embed, {
		tenantId: "t1",
		type: "knowledge",
		content: "Tenant-1 only secret",
		sensitivity: "internal",
		sourceType: "manual",
		scope: { orgId: "o1" },
		visibility: "organization",
	});

	const otherTenantActor = {
		userId: "u9",
		roles: ["member"],
		teamIds: ["t"],
		clearance: "restricted" as const,
	};
	const results = await recall(db, embed, {
		tenantId: "t2",
		actor: otherTenantActor,
		query: "secret",
		scope: { orgId: "o1" },
	});
	expect(results).toHaveLength(0);
	await queryClient.end();
});
