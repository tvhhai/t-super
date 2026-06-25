import { FakeEmbeddingAdapter } from "../src/adapters/embedding";
import { makeTestDb } from "./helpers/db";
import { remember } from "../src/core/memory/remember";

test("fake embeddings are deterministic and 1536-dim", async () => {
	const e = new FakeEmbeddingAdapter();
	const [a] = await e.embed(["hello world"]);
	const [b] = await e.embed(["hello world"]);
	expect(a).toEqual(b);
	expect(a!.length).toBe(1536);
});

test("different text yields different vectors", async () => {
	const e = new FakeEmbeddingAdapter();
	const [a] = await e.embed(["alpha"]);
	const [b] = await e.embed(["beta"]);
	expect(a).not.toEqual(b);
});

test("embedding failure stores memory with embeddingStatus=pending", async () => {
	const { db, queryClient } = await makeTestDb();
	const brokenEmbed = {
		embed: async (_: string[]): Promise<number[][]> => {
			throw new Error("provider unavailable");
		},
	};
	const r = await remember(db, brokenEmbed as any, {
		tenantId: "t-embed-fail",
		type: "knowledge",
		content: "Embedding will fail for this memory",
		sensitivity: "internal",
		sourceType: "manual",
		scope: { projectId: "p-embed" },
	});
	expect(r.id).toBeTruthy();
	expect(r.deduped).toBe(false);
	expect(r.embeddingStatus).toBe("pending");
	await queryClient.end();
});
