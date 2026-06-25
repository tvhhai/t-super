import type { RecallResult } from "./evaluate-recall";
import type { DedupResult } from "./evaluate-dedup";
import type { ConflictResult } from "./evaluate-conflict";
import type { SupersessionResult } from "./evaluate-supersession";
import type { LatencyResult } from "./evaluate-latency";

export interface EvalReport {
	embed: string;
	model: string;
	dim: number;
	recall: RecallResult;
	dedup: DedupResult;
	conflict: ConflictResult;
	supersession: SupersessionResult;
	latency: LatencyResult;
}

// Pass/fail thresholds.
// Precision@K threshold is set dynamically to 90% of the corpus max-achievable
// (computed in evaluate-recall). Static thresholds here are fallbacks.
const T = {
	precisionAtKFraction: 0.9, // must reach 90% of corpus max-achievable P@K
	recallAtK: 0.8,
	mrr: 0.7,
	dedupRate: 1.0,
	fpRate: 0.0,
	conflictRate: 1.0,
	supersessionRate: 1.0,
	// Latency thresholds depend on embedding backend:
	// real embeddings include a network call to Gemini (~400ms) so budget is higher.
	rememberP95Real: 2000,
	rememberP95Fake: 500,
	recallP95: 800,
};

export function printReport(r: EvalReport): void {
	const line = (n = 60) => "─".repeat(n);
	const pct = (n: number) => `${(n * 100).toFixed(0)}%`;
	const ms = (n: number) => `${n}ms`;
	const pass = (ok: boolean) => (ok ? "✓ PASS" : "✗ FAIL");

	console.log(`\n${"═".repeat(60)}`);
	console.log(`  T-super Evaluation Report`);
	console.log(`${"═".repeat(60)}`);
	console.log(`  Date:      ${new Date().toISOString()}`);
	console.log(`  Embedding: ${r.embed} (${r.model}, ${r.dim}-dim)`);

	if (!r.recall.usingRealEmbeddings) {
		console.log(`\n  ⚠  FakeEmbeddingAdapter detected.`);
		console.log(`     Vector similarity is non-semantic (all-zeros).`);
		console.log(
			`     Set GEMINI_API_KEY for meaningful recall quality scores.`,
		);
		console.log(
			`     Dedup, conflict, supersession use structuredKey — unaffected.`,
		);
	}

	// ── RECALL QUALITY ──────────────────────────────────────────────────────
	const precisionThreshold =
		r.recall.maxAchievablePrecisionAtK * T.precisionAtKFraction;
	const rememberP95Threshold = r.recall.usingRealEmbeddings
		? T.rememberP95Real
		: T.rememberP95Fake;

	console.log(`\n  RECALL QUALITY`);
	console.log(`  ${line()}`);
	console.log(
		`  Corpus: ${r.recall.numMemories} memories   Queries: ${r.recall.numQueries}`,
	);
	console.log(
		`  Precision@${r.recall.kPrecision}: ${pct(r.recall.precisionAtK).padEnd(8)} ${pass(r.recall.precisionAtK >= precisionThreshold)}  (threshold ≥ ${pct(precisionThreshold)}, corpus max ${pct(r.recall.maxAchievablePrecisionAtK)})`,
	);
	console.log(
		`  Recall@${r.recall.kRecall}:    ${pct(r.recall.recallAtK).padEnd(8)} ${pass(r.recall.recallAtK >= T.recallAtK)}  (threshold ≥ ${pct(T.recallAtK)})`,
	);
	console.log(
		`  MRR:          ${pct(r.recall.mrr).padEnd(8)} ${pass(r.recall.mrr >= T.mrr)}  (threshold ≥ ${pct(T.mrr)})`,
	);
	console.log(`\n  Per-query breakdown:`);
	for (const q of r.recall.perQuery) {
		console.log(`    "${q.query}..."`);
		console.log(
			`      P@${r.recall.kPrecision}=${pct(q.precision)}  R@${r.recall.kRecall}=${pct(q.recall)}  RR=${q.rr.toFixed(2)}`,
		);
	}

	// ── DEDUP ───────────────────────────────────────────────────────────────
	console.log(`\n  DEDUPLICATION`);
	console.log(`  ${line()}`);
	console.log(
		`  Dedup rate:        ${pct(r.dedup.dedupRate).padEnd(8)} ${pass(r.dedup.dedupRate >= T.dedupRate)}  (${r.dedup.correctlyDeduped}/${r.dedup.duplicatesSent} duplicates caught)`,
	);
	console.log(
		`  False-positive:    ${pct(r.dedup.falsePositiveRate).padEnd(8)} ${pass(r.dedup.falsePositiveRate <= T.fpRate)}  (${r.dedup.falselyDeduped}/${r.dedup.uniquesSent} unique memories falsely deduped)`,
	);

	// ── CONFLICT ────────────────────────────────────────────────────────────
	console.log(`\n  CONFLICT DETECTION`);
	console.log(`  ${line()}`);
	if (r.conflict.note) console.log(`  Note: ${r.conflict.note}`);
	console.log(
		`  Detection rate:    ${pct(r.conflict.detectionRate).padEnd(8)} ${pass(r.conflict.detectionRate >= T.conflictRate)}  (${r.conflict.conflictsCaught}/${r.conflict.pairsSubmitted} pairs flagged)`,
	);
	console.log(
		`  Both sides review: ${r.conflict.bothSidesInReview}/${r.conflict.pairsSubmitted} pairs`,
	);

	// ── SUPERSESSION ────────────────────────────────────────────────────────
	console.log(`\n  AUTO-SUPERSESSION`);
	console.log(`  ${line()}`);
	if (r.supersession.note) console.log(`  Note: ${r.supersession.note}`);
	console.log(
		`  Supersession rate: ${pct(r.supersession.supersessionRate).padEnd(8)} ${pass(r.supersession.supersessionRate >= T.supersessionRate)}  (${r.supersession.autoSuperseded}/${r.supersession.eligiblePairs} auto-superseded)`,
	);
	if (r.supersession.queuedInsteadOfSuperseded > 0) {
		console.log(
			`  ⚠  ${r.supersession.queuedInsteadOfSuperseded} pair(s) queued for review instead of auto-superseded`,
		);
	}

	// ── LATENCY ─────────────────────────────────────────────────────────────
	console.log(
		`\n  LATENCY (${r.latency.remember.samples} samples each, Supabase cloud)`,
	);
	console.log(`  ${line()}`);
	const rem = r.latency.remember;
	const rec = r.latency.recall;
	console.log(
		`  remember   mean=${ms(rem.mean)}  p50=${ms(rem.p50)}  p95=${ms(rem.p95)}  p99=${ms(rem.p99)}  ${pass(rem.p95 <= rememberP95Threshold)}  (threshold ≤ ${ms(rememberP95Threshold)})`,
	);
	console.log(
		`  recall     mean=${ms(rec.mean)}  p50=${ms(rec.p50)}  p95=${ms(rec.p95)}  p99=${ms(rec.p99)}  ${pass(rec.p95 <= T.recallP95)}  (threshold ≤ ${ms(T.recallP95)})`,
	);

	// ── VERDICT ─────────────────────────────────────────────────────────────
	const checks = [
		r.recall.precisionAtK >= precisionThreshold,
		r.recall.recallAtK >= T.recallAtK,
		r.recall.mrr >= T.mrr,
		r.dedup.dedupRate >= T.dedupRate,
		r.dedup.falsePositiveRate <= T.fpRate,
		r.conflict.detectionRate >= T.conflictRate,
		r.supersession.supersessionRate >= T.supersessionRate,
		rem.p95 <= rememberP95Threshold,
		rec.p95 <= T.recallP95,
	];
	const passed = checks.filter(Boolean).length;
	const allPass = checks.every(Boolean);

	console.log(`\n  ${line()}`);
	console.log(
		`  VERDICT: ${allPass ? "✓ ALL CHECKS PASSED" : `✗ ${checks.length - passed} CHECK(S) FAILED`}  (${passed}/${checks.length})`,
	);
	if (!r.recall.usingRealEmbeddings) {
		console.log(
			`  ⚠  Recall quality scores reflect FTS only — not representative of production.`,
		);
	}
	console.log(`${"═".repeat(60)}\n`);
}
