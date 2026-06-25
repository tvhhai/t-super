export type MemoryType =
	| "knowledge"
	| "workflow"
	| "interaction"
	| "decision"
	| "entity";

export type Sensitivity = "public" | "internal" | "confidential" | "restricted";

export const SENSITIVITY_RANK: Record<Sensitivity, number> = {
	public: 0,
	internal: 1,
	confidential: 2,
	restricted: 3,
};

export interface Scope {
	orgId?: string;
	teamId?: string;
	projectId?: string;
	workflowId?: string;
	userId?: string;
}

export interface Actor {
	userId: string;
	roles: string[];
	teamIds: string[];
	clearance: Sensitivity;
}
