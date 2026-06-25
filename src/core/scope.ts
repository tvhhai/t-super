import type { Scope } from "./types";

const ABSENT = "∅";

export function scopeTuple(scope: Scope): string {
	return [
		`org=${scope.orgId ?? ABSENT}`,
		`team=${scope.teamId ?? ABSENT}`,
		`project=${scope.projectId ?? ABSENT}`,
		`workflow=${scope.workflowId ?? ABSENT}`,
		`user=${scope.userId ?? ABSENT}`,
	].join("|");
}
