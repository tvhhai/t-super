import { GeminiEmbeddingAdapter } from "../src/adapters/gemini-embedding";

const apiKey = process.env.GEMINI_API_KEY;

// Skip entire suite if no API key — unit tests use FakeEmbeddingAdapter instead.
const describeOrSkip = apiKey ? describe : describe.skip;

describeOrSkip("GeminiEmbeddingAdapter (live API)", () => {
	const adapter = new GeminiEmbeddingAdapter(apiKey!);

	test("returns 1536-dim vectors", async () => {
		const [vec] = await adapter.embed(["Hello, T-super"]);
		expect(vec).toHaveLength(1536);
		expect(typeof vec![0]).toBe("number");
	}, 15000);

	test("different texts produce different vectors", async () => {
		const [a, b] = await adapter.embed([
			"refund policy is 30 days",
			"employee salary data",
		]);
		expect(a).not.toEqual(b);
	}, 15000);

	test("same text produces identical vectors (deterministic)", async () => {
		const [a] = await adapter.embed(["governance is the differentiator"]);
		const [b] = await adapter.embed(["governance is the differentiator"]);
		expect(a).toEqual(b);
	}, 15000);

	test("batches larger than 1 text", async () => {
		const texts = Array.from(
			{ length: 5 },
			(_, i) => `sample text number ${i}`,
		);
		const vecs = await adapter.embed(texts);
		expect(vecs).toHaveLength(5);
		for (const v of vecs) expect(v).toHaveLength(1536);
	}, 30000);
});
