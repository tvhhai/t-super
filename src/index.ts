import { serve } from "@hono/node-server";
import { makeDb } from "./db/client";
import { GeminiEmbeddingAdapter } from "./adapters/gemini-embedding";
import { FakeEmbeddingAdapter } from "./adapters/embedding";
import { OpenAICompatibleLLMAdapter } from "./adapters/openai-llm";
import type { LLMAdapter } from "./adapters/llm";
import { createApp } from "./server";

const DATABASE_URL = process.env["DATABASE_URL"];
const GEMINI_API_KEY = process.env["GEMINI_API_KEY"];
const DEEPSEEK_API_KEY = process.env["DEEPSEEK_API_KEY"];
const GROK_API_KEY = process.env["GROK_API_KEY"];
const JWT_SECRET = process.env["JWT_SECRET"];
const ADMIN_SECRET = process.env["ADMIN_SECRET"];
const REQUIRE_JWT = process.env["REQUIRE_JWT"] === "true";
const PORT = Number(process.env["PORT"] ?? 3000);

if (!DATABASE_URL) {
	console.error("ERROR: DATABASE_URL is required");
	process.exit(1);
}

if (!JWT_SECRET) {
	console.error(
		"ERROR: JWT_SECRET is required — set it in .env to sign and verify Bearer tokens",
	);
	process.exit(1);
}

if (!ADMIN_SECRET) {
	console.warn(
		"WARN: ADMIN_SECRET not set — POST /admin/generate-token will be disabled",
	);
}

const { db, queryClient } = makeDb(DATABASE_URL);

const embed = GEMINI_API_KEY
	? new GeminiEmbeddingAdapter(GEMINI_API_KEY)
	: new FakeEmbeddingAdapter();

let llm: LLMAdapter | undefined;
if (DEEPSEEK_API_KEY) {
	llm = new OpenAICompatibleLLMAdapter({
		baseUrl: "https://api.deepseek.com",
		apiKey: DEEPSEEK_API_KEY,
		model: process.env["DEEPSEEK_MODEL"] ?? "deepseek-chat",
		maxTokens: 1500,
	});
	console.log(
		`LLM: DeepSeek (${process.env["DEEPSEEK_MODEL"] ?? "deepseek-chat"})`,
	);
} else if (GROK_API_KEY) {
	// Grok free tier has limited tokens — keep output short.
	llm = new OpenAICompatibleLLMAdapter({
		baseUrl: "https://api.x.ai/v1",
		apiKey: GROK_API_KEY,
		model: process.env["GROK_MODEL"] ?? "grok-3-mini",
		maxTokens: 600,
	});
	console.log(
		`LLM: Grok (${process.env["GROK_MODEL"] ?? "grok-3-mini"}, free tier)`,
	);
} else {
	console.warn(
		"WARN: No LLM API key set (DEEPSEEK_API_KEY / GROK_API_KEY) — summarizeSession falls back to naive concatenation",
	);
}

if (!GEMINI_API_KEY) {
	console.warn(
		"WARN: GEMINI_API_KEY not set — using FakeEmbeddingAdapter (non-semantic)",
	);
}

if (!REQUIRE_JWT) {
	console.warn(
		"WARN: REQUIRE_JWT not set — body actor trusted without a token (internal use only)",
	);
}

const app = createApp(db, embed, llm, JWT_SECRET, REQUIRE_JWT, ADMIN_SECRET);

serve({ fetch: app.fetch, port: PORT }, (info) => {
	console.log(`T-super listening on http://localhost:${info.port}`);
	console.log(
		`Embedding: ${embed.constructor.name} (${embed.model}, ${embed.dim}-dim)`,
	);
});

process.on("SIGTERM", async () => {
	await queryClient.end();
	process.exit(0);
});
