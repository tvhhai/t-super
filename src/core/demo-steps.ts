import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { EmbeddingAdapter } from "../adapters/embedding";
import { remember } from "./memory/remember";
import { recallHybrid } from "./memory/recall";
import { dispute } from "./governance/dispute";
import { approveMemory } from "./governance/review";
import { getProvenance } from "./governance/provenance";

const AGENT = {
	userId: "agent-007",
	roles: ["support"],
	teamIds: ["support-team"],
	clearance: "confidential" as const,
};
const AGENT2 = { ...AGENT, userId: "agent-008" };
const REVIEWER = {
	userId: "supervisor-1",
	roles: ["reviewer", "admin"],
	teamIds: ["support-team"],
	clearance: "confidential" as const,
};
const SCOPE = { teamId: "support-team", orgId: "acme-corp" };

const SEED_DATA = [
	{
		type: "knowledge" as const,
		title: "Refund Policy — Standard",
		content:
			"Customers may request a full refund within 30 days of purchase. Refunds are processed within 5–7 business days. No questions asked for orders under $200.",
		sensitivity: "internal" as const,
		sourceType: "document" as const,
		visibility: "organization" as const,
	},
	{
		type: "knowledge" as const,
		title: "Refund Policy — Enterprise",
		content:
			"Enterprise customers (contract value > $10k/yr) are eligible for refunds within 60 days. All enterprise refund requests must be escalated to the account team before processing.",
		sensitivity: "confidential" as const,
		sourceType: "document" as const,
		visibility: "team" as const,
	},
	{
		type: "knowledge" as const,
		title: "Escalation SOP — Priority 0 Incidents",
		content:
			"P0 incidents (complete service outage) require VP Engineering notification within 15 minutes. Support must open a war room channel and page on-call via PagerDuty. Customer comms must go out within 30 minutes.",
		sensitivity: "internal" as const,
		sourceType: "document" as const,
		visibility: "organization" as const,
	},
	{
		type: "decision" as const,
		title: "Decision: Refund approved for ACME-2204",
		content:
			"Approved full refund of $450 for order ACME-2204. Customer reported product defect within 14-day window. Exception granted beyond standard $200 no-questions threshold due to verified defect.",
		sensitivity: "confidential" as const,
		sourceType: "chat" as const,
		visibility: "team" as const,
		structured: {
			orderId: "ACME-2204",
			amount: 450,
			reason: "verified_defect",
			approvedBy: "agent-007",
		} as Record<string, unknown>,
		structuredKey: "order:ACME-2204",
	},
	{
		type: "interaction" as const,
		title: "Customer feedback — ACME-1987 escalation",
		content:
			"Customer Jane Doe expressed frustration about a 3-day delay in refund processing for order ACME-1987. Resolved by fast-tracking the payment. Follow-up scheduled for Monday.",
		sensitivity: "confidential" as const,
		sourceType: "chat" as const,
		visibility: "team" as const,
	},
];

export async function runDemoReset(
	db: PostgresJsDatabase<any>,
	tenantId: string,
) {
	await db.execute(sql`DELETE FROM audit_log WHERE tenant_id = ${tenantId}`);
	await db.execute(sql`DELETE FROM access_log WHERE tenant_id = ${tenantId}`);
	await db.execute(
		sql`DELETE FROM workflow_states WHERE tenant_id = ${tenantId}`,
	);
	const r = await db.execute(
		sql`DELETE FROM memories WHERE tenant_id = ${tenantId} RETURNING id`,
	);
	return { deleted: r.length, tenantId };
}

export async function runDemoSeed(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	tenantId: string,
) {
	const results: { title: string; id: string; deduped: boolean }[] = [];
	for (const m of SEED_DATA) {
		const r = await remember(db, embed, {
			tenantId,
			scope: SCOPE,
			createdBy: "seed-script",
			...m,
		});
		results.push({ title: m.title, id: r.id, deduped: r.deduped });
	}
	return { seeded: results.length, memories: results };
}

export async function runStep1(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	tenantId: string,
) {
	const results = await recallHybrid(db, embed, {
		tenantId,
		query: "customer wants refund after 30 days",
		scope: SCOPE,
		actor: AGENT,
	});
	return {
		actor: AGENT.userId,
		query: "customer wants refund after 30 days",
		results: results.slice(0, 3).map((r) => ({
			type: r.type,
			title: r.title ?? r.content.slice(0, 60),
			score: parseFloat(r.rrfScore.toFixed(4)),
		})),
	};
}

export async function runStep2(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	tenantId: string,
) {
	const decision = await remember(db, embed, {
		tenantId,
		type: "decision",
		title: "Refund decision — ACME-3301",
		content:
			"Approved partial refund of $120 for order ACME-3301. Customer requested refund on day 32, slightly outside 30-day window. Goodwill exception granted given customer tenure (3 years).",
		sensitivity: "confidential",
		sourceType: "chat",
		scope: SCOPE,
		visibility: "team",
		structured: {
			orderId: "ACME-3301",
			amount: 120,
			reason: "goodwill_exception",
			approvedBy: AGENT.userId,
		},
		structuredKey: "order:ACME-3301",
		createdBy: AGENT.userId,
	});
	return {
		actor: AGENT.userId,
		decisionId: decision.id,
		deduped: decision.deduped,
	};
}

export async function runStep3(
	db: PostgresJsDatabase<any>,
	tenantId: string,
	decisionId: string,
) {
	const result = await dispute(db, {
		tenantId,
		memoryId: decisionId,
		reason:
			"Goodwill exceptions require manager pre-approval per Q2 policy update. This was processed without sign-off.",
		actor: AGENT2,
	});
	return { actor: AGENT2.userId, ...result };
}

export async function runStep4(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	tenantId: string,
) {
	const results = await recallHybrid(db, embed, {
		tenantId,
		query: "refund exception goodwill manager approval",
		scope: SCOPE,
		actor: REVIEWER,
	});
	return {
		actor: REVIEWER.userId,
		query: "refund exception goodwill manager approval",
		results: results.slice(0, 3).map((r) => ({
			type: r.type,
			title: r.title ?? r.content.slice(0, 60),
			score: parseFloat(r.rrfScore.toFixed(4)),
		})),
	};
}

export async function runStep5(
	db: PostgresJsDatabase<any>,
	tenantId: string,
	decisionId: string,
) {
	const result = await approveMemory(db, {
		tenantId,
		memoryId: decisionId,
		actor: REVIEWER,
		note: "Verified with agent-007: customer account flagged as VIP. Exception is justified. Policy updated to clarify VIP tier.",
	});
	return { actor: REVIEWER.userId, ...result };
}

export async function runStep6(
	db: PostgresJsDatabase<any>,
	tenantId: string,
	decisionId: string,
) {
	const result = await getProvenance(db, {
		tenantId,
		memoryId: decisionId,
		actor: REVIEWER,
	});
	return { actor: REVIEWER.userId, ...result };
}
