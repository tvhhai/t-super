import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { EmbeddingAdapter } from "../src/adapters/embedding";
import type { Actor } from "../src/core/types";
import { remember } from "../src/core/memory/remember";
import { recallHybrid } from "../src/core/memory/recall";

export interface LatencyBucket {
	p50: number;
	p95: number;
	p99: number;
	mean: number;
	min: number;
	max: number;
	samples: number;
}

export interface LatencyResult {
	remember: LatencyBucket;
	recall: LatencyBucket;
}

const SAMPLES = 20;
const ACTOR: Actor = {
	userId: "eval-latency",
	roles: ["admin"],
	teamIds: [],
	clearance: "restricted",
};

export async function evaluateLatency(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	tenantId: string,
): Promise<LatencyResult> {
	const base = {
		tenantId,
		type: "knowledge" as const,
		sensitivity: "internal" as const,
		sourceType: "api" as const,
		createdBy: "eval-latency",
		scope: { projectId: "eval-latency" },
		visibility: "organization" as const,
	};

	// Warm-up: one write + one recall before measurement
	await remember(db, embed, {
		...base,
		content: "Latency benchmark warm-up record.",
	});
	await recallHybrid(db, embed, {
		tenantId,
		actor: ACTOR,
		query: "warm-up",
		candidateK: 10,
	});

	// Measure remember
	const rememberMs: number[] = [];
	for (let i = 0; i < SAMPLES; i++) {
		const t0 = performance.now();
		await remember(db, embed, {
			...base,
			content: `Latency sample ${i}: system processed request at timestamp ${Date.now()}.`,
		});
		rememberMs.push(performance.now() - t0);
	}

	// Measure recall
	const recallMs: number[] = [];
	for (let i = 0; i < SAMPLES; i++) {
		const t0 = performance.now();
		await recallHybrid(db, embed, {
			tenantId,
			actor: ACTOR,
			query: `system request processing latency benchmark iteration ${i}`,
			candidateK: 20,
		});
		recallMs.push(performance.now() - t0);
	}

	return {
		remember: bucket(rememberMs),
		recall: bucket(recallMs),
	};
}

function bucket(ms: number[]): LatencyBucket {
	const sorted = [...ms].sort((a, b) => a - b);
	return {
		p50: Math.round(pct(sorted, 50)),
		p95: Math.round(pct(sorted, 95)),
		p99: Math.round(pct(sorted, 99)),
		mean: Math.round(ms.reduce((s, v) => s + v, 0) / ms.length),
		min: Math.round(sorted[0]!),
		max: Math.round(sorted[sorted.length - 1]!),
		samples: ms.length,
	};
}

function pct(sorted: number[], p: number): number {
	const idx = Math.ceil((p / 100) * sorted.length) - 1;
	return sorted[Math.max(0, idx)]!;
}
