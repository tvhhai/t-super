import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { Actor } from "../types";

export interface UpdateWorkflowStateInput {
	tenantId: string;
	workflowType: string;
	subjectId?: string;
	currentStep: string;
	completedSteps: string[];
	pendingActions: string[];
	blockers: string[];
	relatedMemoryIds: string[];
	state: Record<string, unknown>;
	actor: Actor;
}

export interface UpdateWorkflowStateResult {
	id: string;
	created: boolean;
}

export async function updateWorkflowState(
	db: PostgresJsDatabase<any>,
	input: UpdateWorkflowStateInput,
): Promise<UpdateWorkflowStateResult> {
	const completedLiteral = sql.raw(
		`ARRAY[${input.completedSteps.map((s) => `'${s.replace(/'/g, "''")}'`).join(",")}]::text[]`,
	);
	const pendingLiteral = sql.raw(
		`ARRAY[${input.pendingActions.map((s) => `'${s.replace(/'/g, "''")}'`).join(",")}]::text[]`,
	);
	const blockersLiteral = sql.raw(
		`ARRAY[${input.blockers.map((s) => `'${s.replace(/'/g, "''")}'`).join(",")}]::text[]`,
	);
	const relatedLiteral = sql.raw(
		input.relatedMemoryIds.length > 0
			? `ARRAY[${input.relatedMemoryIds.map((id) => `'${id.replace(/'/g, "''")}'`).join(",")}]::uuid[]`
			: `ARRAY[]::uuid[]`,
	);

	// Single upsert — atomic, no TOCTOU. Uses column inference so it works with
	// both UNIQUE INDEX and UNIQUE CONSTRAINT (migration 0001/0002).
	const result = await db.execute(sql`
    INSERT INTO workflow_states (
      tenant_id, workflow_type, subject_id, current_step,
      completed_steps, pending_actions, blockers, related_memory_ids, state, updated_by
    ) VALUES (
      ${input.tenantId}, ${input.workflowType}, ${input.subjectId ?? null}, ${input.currentStep},
      ${completedLiteral}, ${pendingLiteral}, ${blockersLiteral}, ${relatedLiteral},
      ${JSON.stringify(input.state)}, ${input.actor.userId}
    )
    ON CONFLICT (tenant_id, workflow_type, subject_id) DO UPDATE SET
      current_step       = EXCLUDED.current_step,
      completed_steps    = EXCLUDED.completed_steps,
      pending_actions    = EXCLUDED.pending_actions,
      blockers           = EXCLUDED.blockers,
      related_memory_ids = EXCLUDED.related_memory_ids,
      state              = EXCLUDED.state,
      updated_by         = EXCLUDED.updated_by,
      updated_at         = now()
    RETURNING id, (xmax = 0) AS inserted
  `);
	const row = result[0] as unknown as { id: string; inserted: boolean };
	return { id: row.id, created: row.inserted };
}
