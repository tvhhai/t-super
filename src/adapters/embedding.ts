import { createHash } from "node:crypto";

export interface EmbeddingAdapter {
	readonly model: string;
	readonly dim: number;
	embed(texts: string[]): Promise<number[][]>;
}

export class FakeEmbeddingAdapter implements EmbeddingAdapter {
	readonly model = "fake";
	readonly dim = 1536;

	async embed(texts: string[]): Promise<number[][]> {
		return texts.map((t) => {
			const seed = createHash("sha256").update(t).digest();
			const v: number[] = [];
			for (let i = 0; i < this.dim; i++) {
				v.push(((seed[i % seed.length] ?? 0) / 255) * 2 - 1);
			}
			return v;
		});
	}
}
