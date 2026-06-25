import { describe, test, expect, vi, afterEach } from "vitest";
import { OpenAICompatibleLLMAdapter } from "../src/adapters/openai-llm";

function makeFetch(status: number, body: unknown): typeof globalThis.fetch {
	return vi.fn().mockResolvedValue({
		ok: status >= 200 && status < 300,
		status,
		json: () => Promise.resolve(body),
		text: () => Promise.resolve(JSON.stringify(body)),
		statusText: String(status),
	}) as unknown as typeof globalThis.fetch;
}

describe("OpenAICompatibleLLMAdapter", () => {
	afterEach(() => vi.restoreAllMocks());

	test("returns trimmed text from a successful response", async () => {
		const fakeFetch = makeFetch(200, {
			choices: [{ message: { content: "  Hello world!  " } }],
		});
		vi.stubGlobal("fetch", fakeFetch);

		const adapter = new OpenAICompatibleLLMAdapter({
			baseUrl: "https://api.example.com",
			apiKey: "test-key",
			model: "test-model",
		});
		const result = await adapter.summarize("Say hello");
		expect(result).toBe("Hello world!");
	});

	test("passes correct headers and model to the API", async () => {
		const fakeFetch = makeFetch(200, {
			choices: [{ message: { content: "ok" } }],
		});
		vi.stubGlobal("fetch", fakeFetch);

		const adapter = new OpenAICompatibleLLMAdapter({
			baseUrl: "https://api.example.com",
			apiKey: "sk-test",
			model: "my-model",
			maxTokens: 500,
		});
		await adapter.summarize("prompt");

		const call = (fakeFetch as ReturnType<typeof vi.fn>).mock.calls[0]!;
		expect(call[0]).toBe("https://api.example.com/chat/completions");
		const body = JSON.parse(call[1].body);
		expect(body.model).toBe("my-model");
		expect(body.max_tokens).toBe(500);
		expect(body.messages[0].content).toBe("prompt");
		expect(call[1].headers["Authorization"]).toBe("Bearer sk-test");
	});

	test("throws on non-2xx response", async () => {
		vi.stubGlobal("fetch", makeFetch(429, { error: "rate limited" }));

		const adapter = new OpenAICompatibleLLMAdapter({
			baseUrl: "https://api.example.com",
			apiKey: "k",
			model: "m",
		});
		await expect(adapter.summarize("p")).rejects.toThrow("LLM API 429");
	});

	test("throws when choices array is empty", async () => {
		vi.stubGlobal("fetch", makeFetch(200, { choices: [] }));

		const adapter = new OpenAICompatibleLLMAdapter({
			baseUrl: "https://api.example.com",
			apiKey: "k",
			model: "m",
		});
		await expect(adapter.summarize("p")).rejects.toThrow(
			"LLM returned empty response",
		);
	});

	test("throws on timeout (AbortError)", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockImplementation((_url: string, opts: RequestInit) => {
				return new Promise<Response>((_resolve, reject) => {
					opts.signal?.addEventListener("abort", () => {
						const err = new Error("The operation was aborted.");
						err.name = "AbortError";
						reject(err);
					});
				});
			}),
		);

		const adapter = new OpenAICompatibleLLMAdapter({
			baseUrl: "https://api.example.com",
			apiKey: "k",
			model: "m",
			timeoutMs: 50,
		});
		await expect(adapter.summarize("p")).rejects.toThrow(
			"timed out after 50ms",
		);
	});
});
