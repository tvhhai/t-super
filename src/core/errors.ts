export function apiErr(
	code: string,
	message: string,
	status: number,
	details: Record<string, unknown> | null = null,
): {
	error: string;
	message: string;
	details: Record<string, unknown> | null;
	status: number;
} {
	return { error: code, message, details, status };
}
