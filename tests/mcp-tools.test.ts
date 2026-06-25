import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { makeTestDb } from "./helpers/db";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { buildTools } from "../src/mcp/tools";

let db: any;
let queryClient: any;
const embed = new FakeEmbeddingAdapter();
const TENANT = "t-mcp";
const ACTOR = {
	userId: "mcp-user",
	roles: ["member"],
	teamIds: ["team1"],
	clearance: "internal" as const,
};

beforeAll(async () => {
	({ db, queryClient } = await makeTestDb());
});
afterAll(async () => {
	await queryClient.end();
});

describe("MCP tools", () => {
	test("remember tool stores a memory and returns id", async () => {
		const tools = buildTools(db, embed);
		const result = await tools["remember"]!.execute({
			tenantId: TENANT,
			type: "knowledge",
			content: "MCP tool test: support SOP for refund escalation.",
			sensitivity: "internal",
			sourceType: "document",
			scope: { teamId: "team1" },
			visibility: "organization",
			actor: ACTOR,
		});
		expect((result as any).id).toBeTruthy();
		expect((result as any).deduped).toBe(false);
	});

	test("recall tool returns memories with rrfScore", async () => {
		const tools = buildTools(db, embed);
		const result = await tools["recall"]!.execute({
			tenantId: TENANT,
			query: "refund escalation support",
			scope: { teamId: "team1" },
			actor: ACTOR,
		});
		expect(Array.isArray((result as any).results)).toBe(true);
		expect((result as any).results.length).toBeGreaterThan(0);
		expect(typeof (result as any).results[0].rrfScore).toBe("number");
	});

	test("dispute tool marks memory needs_review", async () => {
		const tools = buildTools(db, embed);
		const remembered = (await tools["remember"]!.execute({
			tenantId: TENANT,
			type: "knowledge",
			content: "Disputable SOP content via MCP.",
			sensitivity: "internal",
			sourceType: "document",
			scope: { teamId: "team1" },
			visibility: "team",
			actor: ACTOR,
		})) as any;
		const result = await tools["dispute"]!.execute({
			tenantId: TENANT,
			memoryId: remembered.id,
			reason: "Outdated information.",
			actor: ACTOR,
		});
		expect((result as any).reviewState).toBe("disputed");
	});
});
