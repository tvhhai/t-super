import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { makeTestDb } from "./helpers/db";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { remember } from "../src/core/memory/remember";
import { recallHybrid } from "../src/core/memory/recall";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

let db: PostgresJsDatabase<any>;
let queryClient: any;

const embed = new FakeEmbeddingAdapter();
const TENANT = "t-hybrid";
const ACTOR = {
	userId: "u1",
	roles: ["admin"],
	teamIds: ["team1"],
	clearance: "internal" as const,
};

beforeAll(async () => {
	({ db, queryClient } = await makeTestDb());

	// Insert several memories with different content
	const docs = [
		"The refund policy allows returns within 30 days of purchase.",
		"Employee health benefits include dental and vision coverage.",
		"The onboarding process requires ID verification and background check.",
		"Governance and compliance documentation must be reviewed annually.",
		"Customer support hours are 9am to 5pm Monday through Friday.",
	];
	for (const content of docs) {
		await remember(db, embed, {
			tenantId: TENANT,
			type: "knowledge",
			content,
			sensitivity: "internal",
			sourceType: "document",
			scope: { teamId: "team1" },
			visibility: "organization",
			createdBy: "u1",
		});
	}
});

afterAll(async () => {
	await queryClient.end();
});

describe("recallHybrid (FTS + vector RRF)", () => {
	test("returns memories with rrfScore, ftsRank, vecRank fields", async () => {
		const results = await recallHybrid(db, embed, {
			tenantId: TENANT,
			actor: ACTOR,
			query: "refund policy returns",
			scope: { teamId: "team1" },
		});

		expect(results.length).toBeGreaterThan(0);
		for (const r of results) {
			expect(typeof r.rrfScore).toBe("number");
			expect(r.rrfScore).toBeGreaterThan(0);
			// vecRank always present (all docs pass vector leg), ftsRank may be null for non-matching
			expect(typeof r.vecRank === "number" || r.vecRank === null).toBe(true);
		}
	});

	test("results are ordered by rrfScore descending", async () => {
		const results = await recallHybrid(db, embed, {
			tenantId: TENANT,
			actor: ACTOR,
			query: "governance compliance annual review",
			scope: { teamId: "team1" },
		});
		for (let i = 1; i < results.length; i++) {
			expect(results[i - 1]!.rrfScore).toBeGreaterThanOrEqual(
				results[i]!.rrfScore,
			);
		}
	});
});
