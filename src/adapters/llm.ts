export interface LLMAdapter {
	summarize(prompt: string): Promise<string>;
}

export class FakeLLMAdapter implements LLMAdapter {
	async summarize(prompt: string): Promise<string> {
		return `[FAKE SUMMARY] ${prompt.slice(0, 120)}`;
	}
}
