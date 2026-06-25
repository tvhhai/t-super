/**
 * Tests for multi-team actor recall behaviour (I3).
 *
 * An actor with multiple teamIds and no explicit scope.teamId should be able
 * to recall team-scoped memories without specifying a team on every call.
 */
import { makeTestDb } from "./helpers/db";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { remember } from "../src/core/memory/remember";
import { recallHybrid } from "../src/core/memory/recall";

const embed = new FakeEmbeddingAdapter();
const TENANT = "t-multiteam";

test("single-team actor recalls team-scoped memory by default (baseline)", async () => {
	const { db, queryClient } = await makeTestDb();

	await remember(db, embed, {
		tenantId: TENANT,
		type: "knowledge",
		content: "Team alpha policy for single-team actor",
		sensitivity: "internal",
		sourceType: "manual",
		scope: { teamId: "alpha" },
		visibility: "team",
	});

	const actor = {
		userId: "u1",
		roles: ["member"],
		teamIds: ["alpha"],
		clearance: "internal" as const,
	};
	const results = await recallHybrid(db, embed, {
		tenantId: TENANT,
		actor,
		query: "alpha policy",
	});

	expect(results.map((r) => r.content)).toContain(
		"Team alpha policy for single-team actor",
	);
	await queryClient.end();
}, 15000);

test("multi-team actor with explicit scope.teamId recalls that team's memory", async () => {
	const { db, queryClient } = await makeTestDb();

	await remember(db, embed, {
		tenantId: TENANT,
		type: "knowledge",
		content: "Team beta policy for explicit scope test",
		sensitivity: "internal",
		sourceType: "manual",
		scope: { teamId: "beta" },
		visibility: "team",
	});

	const actor = {
		userId: "u2",
		roles: ["member"],
		teamIds: ["alpha", "beta"],
		clearance: "internal" as const,
	};
	const results = await recallHybrid(db, embed, {
		tenantId: TENANT,
		actor,
		query: "beta policy",
		scope: { teamId: "beta" },
	});

	expect(results.map((r) => r.content)).toContain(
		"Team beta policy for explicit scope test",
	);
	await queryClient.end();
}, 15000);

test("multi-team actor with no scope can recall all their teams' memories (I3 fixed)", async () => {
	const { db, queryClient } = await makeTestDb();

	await remember(db, embed, {
		tenantId: TENANT,
		type: "knowledge",
		content: "Team first-of-two multiteam test content",
		sensitivity: "internal",
		sourceType: "manual",
		scope: { teamId: "first" },
		visibility: "team",
	});
	await remember(db, embed, {
		tenantId: TENANT,
		type: "knowledge",
		content: "Team second-of-two multiteam test content",
		sensitivity: "internal",
		sourceType: "manual",
		scope: { teamId: "second" },
		visibility: "team",
	});

	const actor = {
		userId: "u3",
		roles: ["member"],
		teamIds: ["first", "second"],
		clearance: "internal" as const,
	};
	const results = await recallHybrid(db, embed, {
		tenantId: TENANT,
		actor,
		query: "multiteam test content",
	});
	const contents = results.map((r) => r.content);

	// Both teams' memories are reachable for a multi-team actor without explicit scope.
	expect(contents).toContain("Team first-of-two multiteam test content");
	expect(contents).toContain("Team second-of-two multiteam test content");

	await queryClient.end();
}, 15000);
