import type { MemoryType, Sensitivity } from "../src/core/types";

export interface FixtureMemory {
	id: string;
	type: MemoryType;
	content: string;
	sensitivity: Sensitivity;
	sourceType: "document" | "chat" | "api" | "manual";
	confidence?: number;
}

export interface LabeledQuery {
	query: string;
	relevantIds: string[];
}

// 12 memories about a fictional "Acme Software" company.
// Ground-truth relevance is hand-labeled per query below.
export const CORPUS: FixtureMemory[] = [
	{
		id: "m01",
		type: "knowledge",
		content:
			"Refund policy: customers may request a full refund within 30 days of purchase. All plan types are eligible.",
		sensitivity: "public",
		sourceType: "document",
	},
	{
		id: "m02",
		type: "knowledge",
		content:
			"No refunds are issued after 30 days from the purchase date, except for enterprise contracts which may negotiate custom terms.",
		sensitivity: "internal",
		sourceType: "document",
	},
	{
		id: "m03",
		type: "knowledge",
		content:
			"Customer support is available Monday through Friday, 9am to 6pm EST. Weekend support is available for enterprise plans only.",
		sensitivity: "public",
		sourceType: "document",
	},
	{
		id: "m04",
		type: "knowledge",
		content:
			"Password reset can be performed via email verification link or SMS OTP. Tokens expire after 15 minutes.",
		sensitivity: "public",
		sourceType: "document",
	},
	{
		id: "m05",
		type: "knowledge",
		content:
			"API rate limits: Free plan allows 1000 requests per hour. Pro plan allows 10000 requests per hour. Enterprise is unlimited.",
		sensitivity: "internal",
		sourceType: "document",
	},
	{
		id: "m06",
		type: "knowledge",
		content:
			"Data retention policy: all customer data is permanently deleted 90 days after account closure. Data exports must be requested before closure.",
		sensitivity: "internal",
		sourceType: "document",
	},
	{
		id: "m07",
		type: "knowledge",
		content:
			"Enterprise SLA guarantees 99.9% uptime per calendar month. Service credits are issued automatically for downtime exceeding the SLA.",
		sensitivity: "internal",
		sourceType: "document",
	},
	{
		id: "m08",
		type: "decision",
		content:
			"Team decided to use PostgreSQL over MongoDB for the core data store due to better ACID compliance and lower operational overhead.",
		sensitivity: "internal",
		sourceType: "document",
		confidence: 0.9,
	},
	{
		id: "m09",
		type: "decision",
		content:
			"Mobile app launch deferred from Q1 2026 to Q3 2026 due to engineering bandwidth constraints on the infrastructure team.",
		sensitivity: "internal",
		sourceType: "document",
		confidence: 0.85,
	},
	{
		id: "m10",
		type: "interaction",
		content:
			"Customer John Doe (order #1234) requested a refund on 2026-06-15. Approved under the 30-day return policy. Refund amount: $299.",
		sensitivity: "confidential",
		sourceType: "chat",
	},
	{
		id: "m11",
		type: "interaction",
		content:
			"Customer Jane Smith escalated a billing dispute on 2026-06-10: double-charged for Pro plan renewal. Escalated to the finance team for resolution.",
		sensitivity: "confidential",
		sourceType: "chat",
	},
	{
		id: "m12",
		type: "entity",
		content:
			"Enterprise customer: Acme Corp. Plan: Enterprise. Account manager: Sarah Lee. Contract renewal date: 2026-12-01. Premium support tier enabled.",
		sensitivity: "restricted",
		sourceType: "document",
	},
];

// Hand-labeled: which corpus IDs are relevant for each query.
// Actor has clearance: "restricted" so sees all memories.
export const QUERIES: LabeledQuery[] = [
	{
		query: "How does the refund policy work? Can I get my money back?",
		relevantIds: ["m01", "m02"],
	},
	{
		query: "When is customer support available? What are your business hours?",
		relevantIds: ["m03"],
	},
	{
		query: "How do I reset my password if I forgot it?",
		relevantIds: ["m04"],
	},
	{
		query: "What are the API request rate limits for different plans?",
		relevantIds: ["m05"],
	},
	{
		query: "How long do you keep my data after I close my account?",
		relevantIds: ["m06"],
	},
];
