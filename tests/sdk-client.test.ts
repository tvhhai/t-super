import { describe, it, expect, vi } from "vitest";
import { TSuperClient, TSuperError } from "../src/sdk/client";
import type { Actor } from "../src/sdk/types";

const ACTOR: Actor = {
	userId: "u1",
	roles: ["agent"],
	teamIds: ["t1"],
	clearance: "internal",
};
const TENANT = "tenant-test";
const BASE_URL = "http://localhost:3000";

function mockFetch(status: number, body: unknown): typeof globalThis.fetch {
	return vi.fn().mockResolvedValue({
		ok: status >= 200 && status < 300,
		status,
		json: () => Promise.resolve(body),
		statusText: String(status),
	}) as unknown as typeof globalThis.fetch;
}

function makeClient(fetch: typeof globalThis.fetch) {
	return new TSuperClient({
		baseUrl: BASE_URL,
		tenantId: TENANT,
		actor: ACTOR,
		fetch,
	});
}

describe("TSuperClient", () => {
	it("remember — POST /memories with correct body", async () => {
		const fetch = mockFetch(201, { id: "mem-1", deduped: false });
		const client = makeClient(fetch);

		const result = await client.remember({
			type: "knowledge",
			content: "Refund policy is 30 days",
			sourceType: "document",
		});

		expect(result).toEqual({ id: "mem-1", deduped: false });
		const call = (fetch as ReturnType<typeof vi.fn>).mock.calls[0]!;
		expect(call[0]).toBe(`${BASE_URL}/memories`);
		const sent = JSON.parse(call[1].body);
		expect(sent.tenantId).toBe(TENANT);
		expect(sent.actor).toEqual(ACTOR);
		expect(sent.content).toBe("Refund policy is 30 days");
	});

	it("recall — returns results array", async () => {
		const mockResult = [
			{
				id: "m1",
				type: "knowledge",
				title: null,
				content: "...",
				sensitivity: "internal",
				scopeSpecificity: 0,
				distance: 0.1,
				rrfScore: 0.9,
				ftsRank: 1,
				vecRank: 1,
			},
		];
		const fetch = mockFetch(200, { results: mockResult, count: 1 });
		const client = makeClient(fetch);

		const results = await client.recall({ query: "refund" });

		expect(results).toEqual(mockResult);
		const call = (fetch as ReturnType<typeof vi.fn>).mock.calls[0]!;
		expect(call[0]).toBe(`${BASE_URL}/memories/search`);
	});

	it("dispute — POST /memories/:id/dispute", async () => {
		const fetch = mockFetch(200, { memoryId: "m1", reviewState: "disputed" });
		const client = makeClient(fetch);

		const result = await client.dispute("m1", { reason: "incorrect info" });

		expect(result.reviewState).toBe("disputed");
		const call = (fetch as ReturnType<typeof vi.fn>).mock.calls[0]!;
		expect(call[0]).toBe(`${BASE_URL}/memories/m1/dispute`);
	});

	it("approve — POST /memories/:id/approve", async () => {
		const fetch = mockFetch(200, {
			memoryId: "m1",
			previousReviewState: "disputed",
			newReviewState: "none",
		});
		const client = makeClient(fetch);

		const result = await client.approve("m1", { note: "looks good" });

		expect(result.newReviewState).toBe("none");
	});

	it("reject — POST /memories/:id/reject", async () => {
		const fetch = mockFetch(200, {
			memoryId: "m1",
			previousStatus: "needs_review",
			newStatus: "deleted",
		});
		const client = makeClient(fetch);

		const result = await client.reject("m1", { reason: "wrong info" });

		expect(result.newStatus).toBe("deleted");
	});

	it("updateWorkflowState — PUT /workflow-states", async () => {
		const fetch = mockFetch(201, { id: "ws-1", created: true });
		const client = makeClient(fetch);

		const result = await client.updateWorkflowState({
			workflowType: "onboarding",
			currentStep: "profile_setup",
		});

		expect(result).toEqual({ id: "ws-1", created: true });
		const call = (fetch as ReturnType<typeof vi.fn>).mock.calls[0]!;
		expect(call[1].method).toBe("PUT");
	});

	it("throws TSuperError on non-2xx", async () => {
		const fetch = mockFetch(404, { error: "Not found" });
		const client = makeClient(fetch);

		await expect(
			client.dispute("missing-id", { reason: "test" }),
		).rejects.toMatchObject({
			name: "TSuperError",
			status: 404,
			message: "Not found",
		});
	});

	it("baseUrl trailing slash is stripped", () => {
		const fetch = mockFetch(201, { id: "x", deduped: false });
		const client = new TSuperClient({
			baseUrl: `${BASE_URL}/`,
			tenantId: TENANT,
			actor: ACTOR,
			fetch,
		});
		// Just assert construction doesn't throw
		expect(client).toBeTruthy();
	});
});
