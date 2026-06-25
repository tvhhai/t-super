import { createHash } from "node:crypto";
import { scopeTuple } from "./scope";
import type { Scope } from "./types";

function normalize(content: string): string {
	return content.trim().replace(/\s+/g, " ").toLowerCase();
}

export function contentHash(
	content: string,
	tenantId: string,
	scope: Scope,
): string {
	const payload = `${normalize(content)}‖${tenantId}‖${scopeTuple(scope)}`;
	return createHash("sha256").update(payload, "utf8").digest("hex");
}

// Privacy-safe hash for the access log — raw query text / scope tuples are never stored.
export function sha256(value: string): string {
	return createHash("sha256").update(value, "utf8").digest("hex");
}
