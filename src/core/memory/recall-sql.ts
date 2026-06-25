import { sql, type SQL } from "drizzle-orm";
import type { MemoryType } from "../types";

export function uuidArrayLiteral(ids: string[]) {
	return ids.length > 0
		? sql.raw(`ARRAY[${ids.map((x) => `'${x}'`).join(",")}]::uuid[]`)
		: sql.raw("ARRAY[]::uuid[]");
}

export function textArrayLiteral(ids: string[]) {
	return ids.length > 0
		? sql.raw(
				`ARRAY[${ids.map((x) => `'${x.replace(/'/g, "''")}'`).join(",")}]::text[]`,
			)
		: sql.raw("ARRAY[]::text[]");
}

export function memoryTypesLiteral(types: MemoryType[] | undefined) {
	return types && types.length > 0
		? sql.raw(`ARRAY[${types.map((t) => `'${t}'`).join(",")}]::memory_type[]`)
		: null;
}

export function vectorLiteral(vector: number[]) {
	return sql.raw(`'[${vector.join(",")}]'::vector`);
}

export function buildTeamFilter(
	alias: string,
	explicitTeamId: string | undefined,
	actorTeamIds: string[],
): SQL {
	if (explicitTeamId) {
		return sql`(${sql.raw(`${alias}.scope_team_id`)} IS NULL OR ${sql.raw(`${alias}.scope_team_id`)} = ${explicitTeamId})`;
	}
	if (actorTeamIds.length > 0) {
		const literal = textArrayLiteral(actorTeamIds);
		return sql`(${sql.raw(`${alias}.scope_team_id`)} IS NULL OR ${sql.raw(`${alias}.scope_team_id`)} = ANY(${literal}))`;
	}
	return sql`${sql.raw(`${alias}.scope_team_id`)} IS NULL`;
}

export function typesFilter(
	typesLiteral: ReturnType<typeof memoryTypesLiteral>,
) {
	return sql`(${typesLiteral ?? sql.raw("NULL::memory_type[]")} IS NULL OR m.type = ANY(${typesLiteral ?? sql.raw("NULL::memory_type[]")}))`;
}
