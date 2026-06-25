import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { makeTestDb } from "./helpers/db";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { remember } from "../src/core/memory/remember";
import { dispute } from "../src/core/governance/dispute";
import { approveMemory } from "../src/core/governance/review";
import { getProvenance } from "../src/core/governance/provenance";

let db: any;
let queryClient: any;
const embed = new FakeEmbeddingAdapter();
const TENANT = "t-provenance";
const ACTOR = {
	userId: "auditor-1",
	roles: ["admin"],
	teamIds: ["team-provenance"],
	clearance: "confidential" as const,
};
const INTERNAL_ACTOR = {
	userId: "agent-1",
	roles: ["agent"],
	teamIds: ["team-provenance"],
	clearance: "internal" as const,
};

beforeAll(async () => {
	({ db, queryClient } = await makeTestDb());
});
afterAll(async () => {
	await queryClient.end();
});

describe("provenance core", () => {
	test("getProvenance returns memory + full audit trail", async () => {
		const mem = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "Escalation policy v3 - all P0s require VP sign-off.",
			sensitivity: "confidential",
			sourceType: "document",
			scope: { teamId: ACTOR.teamIds[0], projectId: "proj-1" },
			visibility: "team",
			createdBy: ACTOR.userId,
		});

		await dispute(db, {
			tenantId: TENANT,
			memoryId: mem.id,
			reason: "Policy changed in Q2.",
			actor: ACTOR,
		});
		await approveMemory(db, {
			tenantId: TENANT,
			memoryId: mem.id,
			actor: ACTOR,
			note: "Confirmed with VP.",
		});

		const result = await getProvenance(db, {
			tenantId: TENANT,
			memoryId: mem.id,
			actor: ACTOR,
		});

		expect(result.memoryId).toBe(mem.id);
		expect(result.memory).not.toBeNull();
		expect(result.memory!.status).toBe("active");

		const actions = result.auditTrail.map((e) => e.action);
		expect(actions).toContain("remember");
		expect(actions).toContain("dispute");
		expect(actions).toContain("approve");
		expect(result.auditTrail.length).toBeGreaterThanOrEqual(3);
	});

	test("getProvenance returns null memory for unknown id", async () => {
		const result = await getProvenance(db, {
			tenantId: TENANT,
			memoryId: "00000000-0000-0000-0000-000000000000",
			actor: ACTOR,
		});
		expect(result.memory).toBeNull();
		expect(result.auditTrail).toHaveLength(0);
	});

	test("getProvenance returns null memory when actor lacks clearance", async () => {
		const restrictedMem = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "Restricted policy details - board-only compensation data.",
			sensitivity: "restricted",
			sourceType: "document",
			scope: { teamId: ACTOR.teamIds[0] },
			visibility: "team",
			createdBy: ACTOR.userId,
		});

		const result = await getProvenance(db, {
			tenantId: TENANT,
			memoryId: restrictedMem.id,
			actor: INTERNAL_ACTOR,
		});
		expect(result.memory).toBeNull();
		expect(result.auditTrail).toHaveLength(0);
	});

	test("getProvenance hides private memories from non-owners", async () => {
		const privateOwner = {
			userId: "owner-1",
			roles: ["member"],
			teamIds: ["team1"],
			clearance: "confidential" as const,
		};
		const otherActor = {
			userId: "other-1",
			roles: ["member"],
			teamIds: ["team1"],
			clearance: "confidential" as const,
		};

		const privateMem = await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content: "Private compensation note for one reviewer only.",
			sensitivity: "confidential",
			sourceType: "document",
			scope: {},
			visibility: "private",
			createdBy: privateOwner.userId,
		});

		const result = await getProvenance(db, {
			tenantId: TENANT,
			memoryId: privateMem.id,
			actor: otherActor,
		});
		expect(result.memory).toBeNull();
		expect(result.auditTrail).toHaveLength(0);
	});
});
