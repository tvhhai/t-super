import { GoogleGenAI } from "@google/genai";
import type { EmbeddingAdapter } from "./embedding";

const MODEL = "gemini-embedding-001";
const DIM = 1536;
const BATCH_SIZE = 100; // Gemini API limit per call

export class GeminiEmbeddingAdapter implements EmbeddingAdapter {
	readonly model = MODEL;
	readonly dim = DIM;

	private ai: GoogleGenAI;

	constructor(apiKey: string) {
		this.ai = new GoogleGenAI({ apiKey });
	}

	async embed(texts: string[]): Promise<number[][]> {
		const results: number[][] = [];

		for (let i = 0; i < texts.length; i += BATCH_SIZE) {
			const batch = texts.slice(i, i + BATCH_SIZE);
			const response = await this.ai.models.embedContent({
				model: MODEL,
				contents: batch.map((text) => ({ parts: [{ text }], role: "user" })),
				config: { outputDimensionality: DIM },
			});

			const embeddings = response.embeddings;
			if (!embeddings || embeddings.length !== batch.length) {
				throw new Error(
					`Gemini returned ${embeddings?.length ?? 0} embeddings for ${batch.length} inputs`,
				);
			}

			for (const e of embeddings) {
				if (!e.values || e.values.length !== DIM) {
					throw new Error(
						`Expected ${DIM}-dim vector, got ${e.values?.length ?? 0}`,
					);
				}
				results.push(e.values);
			}
		}

		return results;
	}
}
