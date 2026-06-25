import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { makeDb } from "../db/client";
import { GeminiEmbeddingAdapter } from "../adapters/gemini-embedding";
import { FakeEmbeddingAdapter } from "../adapters/embedding";
import { OpenAICompatibleLLMAdapter } from "../adapters/openai-llm";
import type { LLMAdapter } from "../adapters/llm";
import { createMcpServer } from "./server";

const DATABASE_URL = process.env["DATABASE_URL"];
const GEMINI_API_KEY = process.env["GEMINI_API_KEY"];
const DEEPSEEK_API_KEY = process.env["DEEPSEEK_API_KEY"];
const GROK_API_KEY = process.env["GROK_API_KEY"];

if (!DATABASE_URL) {
	process.stderr.write("ERROR: DATABASE_URL is required\n");
	process.exit(1);
}

const { db, queryClient } = makeDb(DATABASE_URL);

const embed = GEMINI_API_KEY
	? new GeminiEmbeddingAdapter(GEMINI_API_KEY)
	: new FakeEmbeddingAdapter();

if (!GEMINI_API_KEY) {
	process.stderr.write(
		"WARN: GEMINI_API_KEY not set — using FakeEmbeddingAdapter\n",
	);
}

let llm: LLMAdapter | undefined;
if (DEEPSEEK_API_KEY) {
	llm = new OpenAICompatibleLLMAdapter({
		baseUrl: "https://api.deepseek.com",
		apiKey: DEEPSEEK_API_KEY,
		model: process.env["DEEPSEEK_MODEL"] ?? "deepseek-chat",
		maxTokens: 1500,
	});
	process.stderr.write(
		`LLM: DeepSeek (${process.env["DEEPSEEK_MODEL"] ?? "deepseek-chat"})\n`,
	);
} else if (GROK_API_KEY) {
	llm = new OpenAICompatibleLLMAdapter({
		baseUrl: "https://api.x.ai/v1",
		apiKey: GROK_API_KEY,
		model: process.env["GROK_MODEL"] ?? "grok-3-mini",
		maxTokens: 600,
	});
	process.stderr.write(
		`LLM: Grok (${process.env["GROK_MODEL"] ?? "grok-3-mini"}, free tier)\n`,
	);
} else {
	process.stderr.write(
		"WARN: No LLM API key set — summarize_session falls back to naive concatenation\n",
	);
}

const server = createMcpServer(db, embed, llm);
const transport = new StdioServerTransport();

await server.connect(transport);

process.on("SIGTERM", async () => {
	await server.close();
	await queryClient.end();
	process.exit(0);
});
