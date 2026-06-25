import type { LLMAdapter } from "./llm";

export interface OpenAICompatibleOptions {
	baseUrl: string;
	apiKey: string;
	model: string;
	maxTokens?: number;
	timeoutMs?: number;
}

interface ChatCompletionResponse {
	choices: Array<{ message: { content: string | null } }>;
}

export class OpenAICompatibleLLMAdapter implements LLMAdapter {
	constructor(private readonly opts: OpenAICompatibleOptions) {}

	async summarize(prompt: string): Promise<string> {
		const controller = new AbortController();
		const timer = setTimeout(
			() => controller.abort(),
			this.opts.timeoutMs ?? 30_000,
		);

		let res: Response;
		try {
			res = await fetch(`${this.opts.baseUrl}/chat/completions`, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${this.opts.apiKey}`,
				},
				body: JSON.stringify({
					model: this.opts.model,
					messages: [{ role: "user", content: prompt }],
					max_tokens: this.opts.maxTokens ?? 1000,
				}),
				signal: controller.signal,
			});
		} catch (err) {
			if ((err as Error).name === "AbortError") {
				throw new Error(
					`LLM request timed out after ${this.opts.timeoutMs ?? 30_000}ms`,
				);
			}
			throw err;
		} finally {
			clearTimeout(timer);
		}

		if (!res.ok) {
			const body = await res.text().catch(() => "(no body)");
			throw new Error(`LLM API ${res.status}: ${body}`);
		}

		const data = (await res.json()) as ChatCompletionResponse;
		const text = data.choices[0]?.message?.content?.trim();
		if (!text) throw new Error("LLM returned empty response");
		return text;
	}
}
