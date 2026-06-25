import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { makeTestDb } from "./helpers/db";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { remember } from "../src/core/memory/remember";
import { getMemoriesByEntity } from "../src/core/memory/entity";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

const embed = new FakeEmbeddingAdapter();
const TENANT = "t-entity";
const ACTOR = {
	userId: "u1",
	roles: ["admin"],
	teamIds: ["team1"],
	clearance: "internal" as const,
};

let db: PostgresJsDatabase<any>;
let queryClient: any;

beforeAll(async () => {
	({ db, queryClient } = await makeTestDb());

	// Two memories sharing the same entity key; different confidence
	await remember(db, embed, {
		tenantId: TENANT,
		type: "knowledge",
		content: "Acme Corp was founded in 2005",
		sensitivity: "internal",
		sourceType: "document",
		scope: { teamId: "team1" },
		structuredKey: "entity:acme-corp",
		confidence: 0.6,
		visibility: "organization",
		createdBy: "u1",
	});
	await remember(db, embed, {
		tenantId: TENANT,
		type: "knowledge",
		content: "Acme Corp rebranded to AcmeCo in 2023",
		sensitivity: "internal",
		sourceType: "document",
		scope: { teamId: "team1" },
		structuredKey: "entity:acme-corp",
		confidence: 0.95,
		visibility: "organization",
		createdBy: "u1",
	});
	// Different entity key — should not appear
	await remember(db, embed, {
		tenantId: TENANT,
		type: "knowledge",
		content: "Beta Inc was founded in 2010",
		sensitivity: "internal",
		sourceType: "document",
		scope: { teamId: "team1" },
		structuredKey: "entity:beta-inc",
		visibility: "organization",
		createdBy: "u1",
	});
});

afterAll(async () => {
	await queryClient.end();
});

describe("getMemoriesByEntity", () => {
	test("returns only memories for the requested structuredKey", async () => {
		const result = await getMemoriesByEntity(db, {
			tenantId: TENANT,
			actor: ACTOR,
			structuredKey: "entity:acme-corp",
		});
		expect(result.structuredKey).toBe("entity:acme-corp");
		expect(result.count).toBe(2);
		expect(result.memories.every((m) => m.content.includes("Acme"))).toBe(true);
	});

	test("results ordered by confidence DESC", async () => {
		const result = await getMemoriesByEntity(db, {
			tenantId: TENANT,
			actor: ACTOR,
			structuredKey: "entity:acme-corp",
		});
		const [first, second] = result.memories;
		expect(first!.confidence).toBeGreaterThan(second!.confidence ?? 0);
	});

	test("returns empty for unknown key", async () => {
		const result = await getMemoriesByEntity(db, {
			tenantId: TENANT,
			actor: ACTOR,
			structuredKey: "entity:unknown",
		});
		expect(result.count).toBe(0);
	});

	test("confidence and importance fields present on results", async () => {
		const result = await getMemoriesByEntity(db, {
			tenantId: TENANT,
			actor: ACTOR,
			structuredKey: "entity:acme-corp",
		});
		for (const m of result.memories) {
			expect("confidence" in m).toBe(true);
			expect("importance" in m).toBe(true);
		}
	});
});
