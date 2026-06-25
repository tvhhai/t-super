// SDK input/output types. Inputs omit tenantId and actor (set at client construction).
// Outputs are re-exported directly from core so callers get the same shapes.

export type { MemoryType, Sensitivity, Scope, Actor } from "../core/types";
export type { RememberResult } from "../core/memory/remember";
export type {
	RecalledMemory,
	RecalledMemoryHybrid,
} from "../core/memory/recall";
export type { DisputeResult } from "../core/governance/dispute";
export type {
	ReviewListResult,
	ReviewListItem,
	ApproveResult,
	RejectResult,
} from "../core/governance/review";
export type {
	ProvenanceResult,
	AuditEntry,
} from "../core/governance/provenance";
export type { ExplainResult, RecallSignals } from "../core/memory/explain";
export type { SummarizeSessionResult } from "../core/session/summarize-session";
export type { UpdateWorkflowStateResult } from "../core/session/update-workflow-state";
export type { EntityRecallResult, EntityMemory } from "../core/memory/entity";
export type { MemoryDetail } from "../core/memory/get-memory";
export type { UpdateMemoryResult } from "../core/memory/update-memory";
export type { DeleteMemoryResult } from "../core/memory/delete-memory";
export type { ArchiveMemoryResult } from "../core/memory/archive-memory";
export type { ContextBundle } from "../core/memory/context";

import type { MemoryType, Sensitivity, Scope } from "../core/types";

export interface RememberParams {
	type: MemoryType;
	content: string;
	sourceType: "document" | "chat" | "workflow" | "api" | "tool" | "manual";
	sensitivity?: Sensitivity;
	scope?: Scope;
	title?: string;
	structured?: Record<string, unknown>;
	structuredKey?: string;
	visibility?: "private" | "team" | "organization" | "custom";
	confidence?: number;
	importance?: number;
	expiresAt?: string;
}

export interface RecallParams {
	query: string;
	scope?: Scope;
	types?: MemoryType[];
	candidateK?: number;
	topK?: number;
	weightByConfidence?: boolean;
}

export interface EntityRecallParams {
	structuredKey: string;
	limit?: number;
}

export interface DisputeParams {
	reason: string;
}

export interface ListReviewParams {
	limit?: number;
	offset?: number;
}

export interface ApproveParams {
	note?: string;
}

export interface RejectParams {
	reason: string;
}

export interface SummarizeSessionParams {
	sessionMemoryIds: string[];
	workflowId?: string;
}

export interface UpdateWorkflowStateParams {
	workflowType: string;
	currentStep: string;
	subjectId?: string;
	completedSteps?: string[];
	pendingActions?: string[];
	blockers?: string[];
	relatedMemoryIds?: string[];
	state?: Record<string, unknown>;
}

export interface ExplainParams {
	query: string;
}

export interface UpdateMemoryParams {
	title?: string;
	content?: string;
	sensitivity?: Sensitivity;
	visibility?: "private" | "team" | "organization" | "custom";
	confidence?: number;
	importance?: number;
	expiresAt?: string | null;
	structured?: Record<string, unknown> | null;
}

export interface DeleteMemoryParams {
	reason?: string;
}

export interface ArchiveParams {
	reason?: string;
}

export interface AssembleContextParams {
	query: string;
	scope?: Scope;
	types?: MemoryType[];
	tokenBudget?: number;
	candidateK?: number;
}

export interface BatchRememberParams {
	memories: RememberParams[];
}
