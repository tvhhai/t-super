import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { makeTestDb } from "./helpers/db";
import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { createApp } from "../src/server";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";

let db: PostgresJsDatabase<any>;
let queryClient: any;
let app: ReturnType<typeof createApp>;

const embed = new FakeEmbeddingAdapter();
const TENANT = "t-server";
const ACTOR = {
	userId: "u1",
	roles: ["reviewer", "member"],
	teamIds: ["team1"],
	clearance: "internal" as const,
};

beforeAll(async () => {
	({ db, queryClient } = await makeTestDb());
	app = createApp(db, embed);
});

afterAll(async () => {
	await queryClient.end();
});

describe("POST /memories", () => {
	test("creates a memory and returns 201", async () => {
		const res = await app.request("/memories", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				type: "knowledge",
				content: "The refund policy is 30 days.",
				sensitivity: "internal",
				sourceType: "document",
				scope: { teamId: "team1" },
				actor: ACTOR,
			}),
		});
		expect(res.status).toBe(201);
		const body = (await res.json()) as any;
		expect(body.id).toBeTruthy();
		expect(body.deduped).toBe(false);

		// actor.userId must be persisted as created_by for provenance + private visibility
		const rows = await db.execute(
			sql`SELECT created_by FROM memories WHERE id = ${body.id}`,
		);
		expect((rows[0] as any).created_by).toBe(ACTOR.userId);
	});

	test("deduplication returns 200 on second call", async () => {
		const payload = {
			tenantId: TENANT,
			type: "knowledge" as const,
			content: "Unique dedup content for server test.",
			sensitivity: "internal" as const,
			sourceType: "manual" as const,
			scope: {},
			actor: ACTOR,
		};
		await app.request("/memories", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(payload),
		});
		const res2 = await app.request("/memories", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(payload),
		});
		expect(res2.status).toBe(200);
		const body = (await res2.json()) as any;
		expect(body.deduped).toBe(true);
	});

	test("validation error on missing required fields returns 400", async () => {
		const res = await app.request("/memories", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ tenantId: TENANT }),
		});
		expect(res.status).toBe(400);
	});
});

describe("POST /memories/:id/dispute", () => {
	test("body needs only reason + actor (no memoryId)", async () => {
		const createRes = await app.request("/memories", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				type: "knowledge",
				content: "Disputable claim for server test.",
				sensitivity: "internal",
				sourceType: "document",
				scope: {},
				actor: ACTOR,
			}),
		});
		const { id } = (await createRes.json()) as any;

		const res = await app.request(`/memories/${id}/dispute`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				reason: "This is wrong.",
				actor: ACTOR,
			}),
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as any;
		expect(body.reviewState).toBe("disputed");
	});

	test("returns 404 for unknown id", async () => {
		const res = await app.request(
			"/memories/00000000-0000-0000-0000-000000000000/dispute",
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ tenantId: TENANT, reason: "x", actor: ACTOR }),
			},
		);
		expect(res.status).toBe(404);
	});
});

describe("POST /memories/search", () => {
	test("returns results with rrfScore field", async () => {
		await app.request("/memories", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				type: "knowledge",
				content: "Hybrid search test: governance and compliance policy.",
				sensitivity: "internal",
				sourceType: "document",
				scope: { teamId: "team1" },
				visibility: "organization",
				actor: ACTOR,
			}),
		});

		const res = await app.request("/memories/search", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				query: "compliance policy",
				actor: ACTOR,
			}),
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as any;
		expect(typeof body.count).toBe("number");
		if (body.results.length > 0) {
			expect(typeof body.results[0].rrfScore).toBe("number");
		}
	});

	test("project-scoped memory with default team visibility is searchable by the actor team", async () => {
		await app.request("/memories", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				type: "knowledge",
				content: "Project timeline review checklist for team one.",
				sensitivity: "internal",
				sourceType: "document",
				scope: { projectId: "project-1" },
				actor: ACTOR,
			}),
		});

		const res = await app.request("/memories/search", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				query: "timeline review checklist",
				scope: { projectId: "project-1" },
				actor: ACTOR,
			}),
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as any;
		expect(body.results.map((r: { content: string }) => r.content)).toContain(
			"Project timeline review checklist for team one.",
		);
	});
});

describe("POST /memories/:id/explain", () => {
	test("returns recall signals and explanation for a known memory", async () => {
		const createRes = await app.request("/memories", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				type: "knowledge",
				content: "Explain route test: compliance policy for data retention.",
				sensitivity: "internal",
				sourceType: "document",
				scope: { teamId: "team1" },
				visibility: "organization",
				actor: ACTOR,
			}),
		});
		const { id } = (await createRes.json()) as any;

		const res = await app.request(`/memories/${id}/explain`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				query: "data retention policy",
				actor: ACTOR,
			}),
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as any;
		expect(body.memoryId).toBe(id);
		expect(typeof body.recallSignals.vectorDistance).toBe("number");
		expect(typeof body.recallSignals.semanticSimilarity).toBe("number");
		expect(typeof body.explanation).toBe("string");
	});

	test("returns 404 for unknown memory id", async () => {
		const res = await app.request(
			"/memories/00000000-0000-0000-0000-000000000000/explain",
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					tenantId: TENANT,
					query: "anything",
					actor: ACTOR,
				}),
			},
		);
		expect(res.status).toBe(404);
	});
});

describe("POST /sessions/summarize", () => {
	test("creates a workflow summary memory and returns 201", async () => {
		const ids: string[] = [];
		for (const content of [
			"Chat: user asked about billing.",
			"Chat: agent explained invoice details.",
		]) {
			const r = await app.request("/memories", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					tenantId: TENANT,
					type: "interaction",
					content,
					sensitivity: "internal",
					sourceType: "chat",
					scope: { teamId: "team1" },
					actor: ACTOR,
				}),
			});
			const { id } = (await r.json()) as any;
			ids.push(id);
		}

		const res = await app.request("/sessions/summarize", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				sessionMemoryIds: ids,
				workflowId: "wf-billing-server-test",
				actor: ACTOR,
			}),
		});
		expect(res.status).toBe(201);
		const body = (await res.json()) as any;
		expect(body.summaryMemoryId).toBeTruthy();
		expect(body.sourceCount).toBe(2);
	});
});

describe("PUT /workflow-states", () => {
	test("creates a workflow state and returns 201", async () => {
		const res = await app.request("/workflow-states", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				workflowType: "onboarding",
				subjectId: "server-test-user-1",
				currentStep: "email_verify",
				completedSteps: ["welcome"],
				pendingActions: ["verify_email"],
				blockers: [],
				relatedMemoryIds: [],
				state: { progress: 10 },
				actor: ACTOR,
			}),
		});
		expect(res.status).toBe(201);
		const body = (await res.json()) as any;
		expect(body.id).toBeTruthy();
		expect(body.created).toBe(true);
	});

	test("upserts on second call and returns 200", async () => {
		const payload = {
			tenantId: TENANT,
			workflowType: "onboarding",
			subjectId: "server-test-user-2",
			currentStep: "step1",
			completedSteps: [] as string[],
			pendingActions: [] as string[],
			blockers: [] as string[],
			relatedMemoryIds: [] as string[],
			state: {},
			actor: ACTOR,
		};
		await app.request("/workflow-states", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(payload),
		});
		const res2 = await app.request("/workflow-states", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ ...payload, currentStep: "step2" }),
		});
		expect(res2.status).toBe(200);
		const body = (await res2.json()) as any;
		expect(body.created).toBe(false);
	});
});

describe("phase 2 governance routes", () => {
	test("POST /memories/review hides team-scoped items from actors outside the team", async () => {
		const secretActor = {
			userId: "team-secret-owner",
			roles: ["reviewer"],
			teamIds: ["team-secret"],
			clearance: "internal" as const,
		};
		const createRes = await app.request("/memories", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				type: "knowledge",
				content: "Sensitive team-secret review item.",
				sensitivity: "internal",
				sourceType: "document",
				scope: {},
				actor: secretActor,
			}),
		});
		const { id } = (await createRes.json()) as any;

		await app.request(`/memories/${id}/dispute`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				reason: "Review needed.",
				actor: secretActor,
			}),
		});

		const reviewRes = await app.request("/memories/review", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ tenantId: TENANT, actor: ACTOR }),
		});
		expect(reviewRes.status).toBe(200);
		const reviewBody = (await reviewRes.json()) as any;
		expect(
			reviewBody.items.find((m: { id: string }) => m.id === id),
		).toBeUndefined();
	});

	test("POST /memories/:id/reject sets status to deleted", async () => {
		const secretActor2 = {
			userId: "team-secret-owner2",
			roles: ["reviewer"],
			teamIds: ["team-secret2"],
			clearance: "internal" as const,
		};
		const createRes = await app.request("/memories", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				type: "knowledge",
				content: "Memory to be rejected via route test.",
				sensitivity: "internal",
				sourceType: "document",
				scope: {},
				actor: secretActor2,
			}),
		});
		const { id } = (await createRes.json()) as any;

		await app.request(`/memories/${id}/dispute`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				reason: "Wrong data.",
				actor: secretActor2,
			}),
		});

		const rejectRes = await app.request(`/memories/${id}/reject`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				reason: "Confirmed incorrect.",
				actor: secretActor2,
			}),
		});
		expect(rejectRes.status).toBe(200);
		const rejectBody = (await rejectRes.json()) as any;
		expect(rejectBody.newStatus).toBe("deleted");
	});

	test("POST /memories/:id/reject returns 409 when memory is not needs_review", async () => {
		const createRes = await app.request("/memories", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				type: "knowledge",
				content: "Active memory for reject-status-guard test.",
				sensitivity: "internal",
				sourceType: "document",
				scope: {},
				actor: ACTOR,
			}),
		});
		const { id } = (await createRes.json()) as any;

		const rejectRes = await app.request(`/memories/${id}/reject`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				reason: "Should fail.",
				actor: ACTOR,
			}),
		});
		expect(rejectRes.status).toBe(409);
	});

	test("POST /memories/:id/approve returns 409 when the memory is not in needs_review", async () => {
		const createRes = await app.request("/memories", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				type: "knowledge",
				content: "Still active memory for route invariant test.",
				sensitivity: "internal",
				sourceType: "document",
				scope: {},
				actor: ACTOR,
			}),
		});
		const { id } = (await createRes.json()) as any;

		const approveRes = await app.request(`/memories/${id}/approve`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ tenantId: TENANT, note: "No-op.", actor: ACTOR }),
		});
		expect(approveRes.status).toBe(409);
	});

	test("POST /memories/:id/provenance hides private memories from non-owners", async () => {
		const ownerActor = {
			userId: "private-owner",
			roles: ["member"],
			teamIds: ["team1"],
			clearance: "confidential" as const,
		};
		const otherActor = {
			userId: "private-other",
			roles: ["member"],
			teamIds: ["team1"],
			clearance: "confidential" as const,
		};

		const createRes = await app.request("/memories", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				tenantId: TENANT,
				type: "knowledge",
				content: "Private provenance route payload.",
				sensitivity: "confidential",
				sourceType: "document",
				scope: {},
				visibility: "private",
				actor: ownerActor,
			}),
		});
		const { id } = (await createRes.json()) as any;

		const provenanceRes = await app.request(`/memories/${id}/provenance`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ tenantId: TENANT, actor: otherActor }),
		});
		expect(provenanceRes.status).toBe(200);
		const provenanceBody = (await provenanceRes.json()) as any;
		expect(provenanceBody.memory).toBeNull();
		expect(provenanceBody.auditTrail).toHaveLength(0);
	});
});

describe("Error response contract", () => {
	test("validation error returns { error, message, details, status } shape", async () => {
		const res = await app.request("/memories", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ tenantId: TENANT }),
		});
		expect(res.status).toBe(400);
		const body = (await res.json()) as any;
		expect(body.error).toBe("VALIDATION_ERROR");
		expect(typeof body.message).toBe("string");
		expect(body.status).toBe(400);
		expect(body.details).toBeDefined();
	});

	test("NOT_FOUND error returns { error, message, details, status } shape", async () => {
		const res = await app.request(
			"/memories/00000000-0000-0000-0000-000000000000/dispute",
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					tenantId: TENANT,
					reason: "testing error shape",
					actor: ACTOR,
				}),
			},
		);
		expect(res.status).toBe(404);
		const body = (await res.json()) as any;
		expect(body.error).toBe("NOT_FOUND");
		expect(typeof body.message).toBe("string");
		expect(body.status).toBe(404);
	});
});
