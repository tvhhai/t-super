import { sql, type SQL } from "drizzle-orm";
import type { Actor } from "./types";

// Values must already be validated by the ActorSchema SAFE_ID_RE at the HTTP boundary.
// This re-check is defense-in-depth for callers that bypass HTTP (e.g. direct core calls).
const SAFE_ID_RE = /^[a-zA-Z0-9_:@.+\-/]{1,256}$/;

function textArrayLiteral(values: string[]): SQL {
	for (const v of values) {
		if (!SAFE_ID_RE.test(v))
			throw new Error(
				`Invalid characters in ID value used in SQL array literal`,
			);
	}
	return sql.raw(
		`ARRAY[${values.map((value) => `'${value.replace(/'/g, "''")}'`).join(",")}]::text[]`,
	);
}

export function visibilityPermissionSql(alias: string, actor: Actor): SQL {
	if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(alias))
		throw new Error(`Invalid SQL alias: ${alias}`);
	const teamIdsLiteral = textArrayLiteral(actor.teamIds);
	const rolesLiteral = textArrayLiteral(actor.roles);

	return sql`
    (
          ${sql.raw(`${alias}.visibility = 'organization'`)}
       OR (${sql.raw(`${alias}.visibility = 'team'`)} AND ${sql.raw(`${alias}.scope_team_id`)} = ANY(${teamIdsLiteral}))
       OR (${sql.raw(`${alias}.visibility = 'private'`)} AND ${sql.raw(`${alias}.created_by`)} = ${actor.userId})
       OR (${sql.raw(`${alias}.allowed_users IS NOT NULL`)} AND ${actor.userId} = ANY(${sql.raw(`${alias}.allowed_users`)}))
       OR (${sql.raw(`${alias}.allowed_roles IS NOT NULL`)} AND ${sql.raw(`${alias}.allowed_roles`)} && ${rolesLiteral})
    )
  `;
}
