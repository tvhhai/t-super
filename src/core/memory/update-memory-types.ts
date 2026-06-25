import type { Actor, Sensitivity } from "../types";

export interface UpdateMemoryInput {
	tenantId: string;
	memoryId: string;
	actor: Actor;
	title?: string;
	content?: string;
	sensitivity?: Sensitivity;
	visibility?: "private" | "team" | "organization" | "custom";
	confidence?: number;
	importance?: number;
	expiresAt?: string | null;
	structured?: Record<string, unknown> | null;
}

export interface UpdateMemoryResult {
	memoryId: string;
	revised: boolean;
	supersededId?: string;
}

export const META_KEYS = [
	"title",
	"sensitivity",
	"visibility",
	"confidence",
	"importance",
	"expiresAt",
	"structured",
];
