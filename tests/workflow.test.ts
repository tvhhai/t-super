import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { makeTestDb } from "./helpers/db";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { FakeLLMAdapter } from "../src/adapters/llm";
import { remember } from "../src/core/memory/remember";
import { summarizeSession } from "../src/core/session/summarize-session";
import { updateWorkflowState } from "../src/core/session/update-workflow-state";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";

let db: PostgresJsDatabase<any>;
let queryClient: any;

const embed = new FakeEmbeddingAdapter();
const TENANT = "t-workflow";
const ACTOR = {
	userId: "u1",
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

describe("updateWorkflowState", () => {
	test("creates a workflow state record", async () => {
		const result = await updateWorkflowState(db, {
			tenantId: TENANT,
			workflowType: "onboarding",
			subjectId: "user-42",
			currentStep: "profile_setup",
			completedSteps: ["welcome"],
			pendingActions: ["verify_email"],
			blockers: [],
			relatedMemoryIds: [],
			state: { progress: 20 },
			actor: ACTOR,
		});
		expect(result.id).toBeTruthy();
		expect(result.created).toBe(true);
	});

	test("upserts: second call updates the same record", async () => {
		const first = await updateWorkflowState(db, {
			tenantId: TENANT,
			workflowType: "onboarding",
			subjectId: "user-99",
			currentStep: "step1",
			completedSteps: [],
			pendingActions: [],
			blockers: [],
			relatedMemoryIds: [],
			state: {},
			actor: ACTOR,
		});
		const second = await updateWorkflowState(db, {
			tenantId: TENANT,
			workflowType: "onboarding",
			subjectId: "user-99",
			currentStep: "step2",
			completedSteps: ["step1"],
			pendingActions: [],
			blockers: [],
			relatedMemoryIds: [],
			state: { progress: 50 },
			actor: ACTOR,
		});
		expect(second.id).toBe(first.id);
		expect(second.created).toBe(false);

		const rows = await db.execute(
			sql`SELECT current_step FROM workflow_states WHERE id = ${first.id}`,
		);
		expect((rows[0] as any).current_step).toBe("step2");
	});
});

describe("summarizeSession", () => {
	test("creates a summary memory from session memories", async () => {
		const ids: string[] = [];
		for (const content of [
			"User asked about refund.",
			"Agent explained 30-day policy.",
			"User confirmed understanding.",
		]) {
			const r = await remember(db, embed, {
				tenantId: TENANT,
				type: "interaction",
				content,
				sensitivity: "internal",
				sourceType: "chat",
				scope: { teamId: "team1" },
				createdBy: "u1",
			});
			ids.push(r.id);
		}

		const result = await summarizeSession(db, embed, {
			tenantId: TENANT,
			sessionMemoryIds: ids,
			workflowId: "wf-refund-001",
			actor: ACTOR,
		});

		expect(result.summaryMemoryId).toBeTruthy();
		expect(result.sourceCount).toBe(3);

		const rows = await db.execute(
			sql`SELECT type, content FROM memories WHERE id = ${result.summaryMemoryId}`,
		);
		const mem = rows[0] as any;
		expect(mem.type).toBe("workflow");
		expect(mem.content).toContain("Session summary");
		expect(mem.content).toContain("refund");
	});

	test("uses LLM adapter when provided", async () => {
		const ids: string[] = [];
		for (const content of [
			"User asked about returns.",
			"Agent clarified the 14-day window.",
		]) {
			const r = await remember(db, embed, {
				tenantId: TENANT,
				type: "interaction",
				content,
				sensitivity: "internal",
				sourceType: "chat",
				scope: { teamId: "team1" },
				createdBy: "u1",
			});
			ids.push(r.id);
		}

		const fakeLLM = new FakeLLMAdapter();
		const result = await summarizeSession(
			db,
			embed,
			{
				tenantId: TENANT,
				sessionMemoryIds: ids,
				workflowId: "wf-returns-001",
				actor: ACTOR,
			},
			fakeLLM,
		);

		expect(result.summaryMemoryId).toBeTruthy();
		const rows = await db.execute(
			sql`SELECT content FROM memories WHERE id = ${result.summaryMemoryId}`,
		);
		const content = (rows[0] as any).content as string;
		expect(content).toContain("[FAKE SUMMARY]");
	});

	test("throws NOT_FOUND when none of the session IDs are accessible", async () => {
		await expect(
			summarizeSession(db, embed, {
				tenantId: TENANT,
				sessionMemoryIds: [
					"00000000-0000-0000-0000-000000000001",
					"00000000-0000-0000-0000-000000000002",
				],
				actor: ACTOR,
			}),
		).rejects.toMatchObject({ code: "NOT_FOUND" });
	});
});
