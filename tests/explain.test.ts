import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { makeTestDb } from "./helpers/db";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { remember } from "../src/core/memory/remember";
import { explainMemory } from "../src/core/memory/explain";

let db: any;
let queryClient: any;
const embed = new FakeEmbeddingAdapter();
const TENANT = "t-explain";
const ACTOR = {
	userId: "analyst-1",
	roles: ["agent"],
	teamIds: ["team-explain"],
	clearance: "internal" as const,
};

beforeAll(async () => {
	({ db, queryClient } = await makeTestDb());
});
afterAll(async () => {
	await queryClient.end();
});

describe("explainMemory", () => {
	test("returns recall signals and explanation for a known memory", async () => {
		const mem = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "Refund policy: customers can request refunds within 30 days.",
			sensitivity: "internal",
			sourceType: "document",
			scope: { teamId: ACTOR.teamIds[0] },
			visibility: "team",
			createdBy: ACTOR.userId,
		});

		const result = await explainMemory(db, embed, {
			tenantId: TENANT,
			memoryId: mem.id,
			query: "refund policy",
			actor: ACTOR,
		});

		expect(result).not.toBeNull();
		expect(result!.memoryId).toBe(mem.id);
		expect(result!.query).toBe("refund policy");
		expect(result!.memory.type).toBe("knowledge");
		expect(result!.memory.sourceType).toBe("document");
		expect(result!.recallSignals.vectorDistance).toBeGreaterThanOrEqual(0);
		expect(result!.recallSignals.semanticSimilarity).toBeGreaterThanOrEqual(0);
		expect(result!.recallSignals.semanticSimilarity).toBeLessThanOrEqual(1);
		expect(result!.explanation).toContain("knowledge memory");
		expect(result!.explanation).toContain("document source");
	});

	test("explanation string contains semantic signal description", async () => {
		const mem = await remember(db, embed, {
			tenantId: TENANT,
			type: "decision",
			content: "Team decided to use PostgreSQL for all data storage needs.",
			sensitivity: "internal",
			sourceType: "manual",
			scope: { teamId: ACTOR.teamIds[0] },
			visibility: "team",
			createdBy: ACTOR.userId,
		});

		const result = await explainMemory(db, embed, {
			tenantId: TENANT,
			memoryId: mem.id,
			query: "database decision",
			actor: ACTOR,
		});

		expect(result).not.toBeNull();
		expect(result!.explanation).toMatch(/semantic similarity/);
		expect(result!.explanation).toContain("decision memory");
	});

	test("auditTrail includes the explain access event", async () => {
		const mem = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "On-call rotation: escalate P0 alerts to the on-call engineer.",
			sensitivity: "internal",
			sourceType: "document",
			scope: { teamId: ACTOR.teamIds[0] },
			visibility: "team",
			createdBy: ACTOR.userId,
		});

		const result = await explainMemory(db, embed, {
			tenantId: TENANT,
			memoryId: mem.id,
			query: "on-call escalation",
			actor: ACTOR,
		});

		expect(result).not.toBeNull();
		const actions = result!.auditTrail.map((e) => e.action);
		expect(actions).toContain("remember");
		// explain itself is logged after the trail is fetched, so not yet in this trail
		// but remember should be present
		expect(actions[0]).toBe("remember");
	});

	test("returns null for unknown memoryId", async () => {
		const result = await explainMemory(db, embed, {
			tenantId: TENANT,
			memoryId: "00000000-0000-0000-0000-000000000000",
			query: "anything",
			actor: ACTOR,
		});
		expect(result).toBeNull();
	});

	test("returns null when actor lacks clearance", async () => {
		const restrictedActor = {
			userId: "low-clearance",
			roles: ["agent"],
			teamIds: ["team-explain"],
			clearance: "public" as const,
		};
		const mem = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "Confidential salary band details for engineering.",
			sensitivity: "confidential",
			sourceType: "document",
			scope: { teamId: ACTOR.teamIds[0] },
			visibility: "team",
			createdBy: ACTOR.userId,
		});

		const result = await explainMemory(db, embed, {
			tenantId: TENANT,
			memoryId: mem.id,
			query: "salary",
			actor: restrictedActor,
		});
		expect(result).toBeNull();
	});

	test("returns null for private memory owned by another user", async () => {
		const owner = {
			userId: "owner-x",
			roles: ["agent"],
			teamIds: ["team-explain"],
			clearance: "internal" as const,
		};
		const other = {
			userId: "other-y",
			roles: ["agent"],
			teamIds: ["team-explain"],
			clearance: "internal" as const,
		};

		const mem = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "Private note for the owner only.",
			sensitivity: "internal",
			sourceType: "manual",
			scope: {},
			visibility: "private",
			createdBy: owner.userId,
		});

		const result = await explainMemory(db, embed, {
			tenantId: TENANT,
			memoryId: mem.id,
			query: "private note",
			actor: other,
		});
		expect(result).toBeNull();
	});
});
