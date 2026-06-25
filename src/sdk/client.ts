import type { Actor } from "../core/types";
import type {
	RememberParams,
	RememberResult,
	RecallParams,
	RecalledMemoryHybrid,
	EntityRecallParams,
	EntityRecallResult,
	DisputeParams,
	DisputeResult,
	ListReviewParams,
	ReviewListResult,
	ApproveParams,
	ApproveResult,
	RejectParams,
	RejectResult,
	ProvenanceResult,
	ExplainParams,
	ExplainResult,
	SummarizeSessionParams,
	SummarizeSessionResult,
	UpdateWorkflowStateParams,
	UpdateWorkflowStateResult,
	MemoryDetail,
	UpdateMemoryParams,
	UpdateMemoryResult,
	DeleteMemoryParams,
	DeleteMemoryResult,
	ArchiveParams,
	ArchiveMemoryResult,
	AssembleContextParams,
	ContextBundle,
	BatchRememberParams,
} from "./types";

export class TSuperError extends Error {
	constructor(
		public readonly status: number,
		message: string,
	) {
		super(message);
		this.name = "TSuperError";
	}
}

export interface TSuperClientOptions {
	baseUrl: string;
	tenantId: string;
	actor: Actor;
	/** Bearer JWT sent as Authorization header on every request. Required for GET endpoints. */
	jwtToken?: string;
	fetch?: typeof globalThis.fetch;
}

export class TSuperClient {
	private readonly baseUrl: string;
	private readonly tenantId: string;
	private readonly actor: Actor;
	private readonly _jwtToken: string | undefined;
	private readonly _fetch: typeof globalThis.fetch;

	constructor(opts: TSuperClientOptions) {
		this.baseUrl = opts.baseUrl.replace(/\/$/, "");
		this.tenantId = opts.tenantId;
		this.actor = opts.actor;
		this._jwtToken = opts.jwtToken;
		this._fetch = opts.fetch ?? globalThis.fetch.bind(globalThis);
	}

	private _headers(extra?: Record<string, string>): Record<string, string> {
		const h: Record<string, string> = {
			"Content-Type": "application/json",
			...extra,
		};
		if (this._jwtToken) h["Authorization"] = `Bearer ${this._jwtToken}`;
		return h;
	}

	private async _handleResponse<T>(res: Response): Promise<T> {
		if (!res.ok) {
			const payload = (await res
				.json()
				.catch(() => ({ error: res.statusText }))) as { error?: string };
			throw new TSuperError(
				res.status,
				payload.error ?? `HTTP ${res.status}`,
			);
		}
		return res.json() as Promise<T>;
	}

	private async _get<T>(path: string): Promise<T> {
		const res = await this._fetch(`${this.baseUrl}${path}`, {
			method: "GET",
			headers: this._headers(),
		});
		return this._handleResponse<T>(res);
	}

	private async _post<T>(path: string, body: unknown): Promise<T> {
		const res = await this._fetch(`${this.baseUrl}${path}`, {
			method: "POST",
			headers: this._headers(),
			body: JSON.stringify(body),
		});
		return this._handleResponse<T>(res);
	}

	private async _patch<T>(path: string, body: unknown): Promise<T> {
		const res = await this._fetch(`${this.baseUrl}${path}`, {
			method: "PATCH",
			headers: this._headers(),
			body: JSON.stringify(body),
		});
		return this._handleResponse<T>(res);
	}

	private async _put<T>(path: string, body: unknown): Promise<T> {
		const res = await this._fetch(`${this.baseUrl}${path}`, {
			method: "PUT",
			headers: this._headers(),
			body: JSON.stringify(body),
		});
		return this._handleResponse<T>(res);
	}

	private async _delete<T>(path: string, body: unknown): Promise<T> {
		const res = await this._fetch(`${this.baseUrl}${path}`, {
			method: "DELETE",
			headers: this._headers(),
			body: JSON.stringify(body),
		});
		return this._handleResponse<T>(res);
	}

	async remember(input: RememberParams): Promise<RememberResult> {
		return this._post("/memories", {
			...input,
			tenantId: this.tenantId,
			actor: this.actor,
		});
	}

	async recall(input: RecallParams): Promise<RecalledMemoryHybrid[]> {
		const res = await this._post<{
			results: RecalledMemoryHybrid[];
			count: number;
		}>("/memories/search", {
			...input,
			tenantId: this.tenantId,
			actor: this.actor,
		});
		return res.results;
	}

	async dispute(
		memoryId: string,
		input: DisputeParams,
	): Promise<DisputeResult> {
		return this._post(`/memories/${encodeURIComponent(memoryId)}/dispute`, {
			...input,
			tenantId: this.tenantId,
			actor: this.actor,
		});
	}

	async listReview(input?: ListReviewParams): Promise<ReviewListResult> {
		return this._post("/memories/review", {
			...input,
			tenantId: this.tenantId,
			actor: this.actor,
		});
	}

	async approve(
		memoryId: string,
		input?: ApproveParams,
	): Promise<ApproveResult> {
		return this._post(`/memories/${encodeURIComponent(memoryId)}/approve`, {
			...input,
			tenantId: this.tenantId,
			actor: this.actor,
		});
	}

	async reject(memoryId: string, input: RejectParams): Promise<RejectResult> {
		return this._post(`/memories/${encodeURIComponent(memoryId)}/reject`, {
			...input,
			tenantId: this.tenantId,
			actor: this.actor,
		});
	}

	async getProvenance(memoryId: string): Promise<ProvenanceResult> {
		return this._post(`/memories/${encodeURIComponent(memoryId)}/provenance`, {
			tenantId: this.tenantId,
			actor: this.actor,
		});
	}

	async explain(
		memoryId: string,
		input: ExplainParams,
	): Promise<ExplainResult> {
		return this._post(`/memories/${encodeURIComponent(memoryId)}/explain`, {
			...input,
			tenantId: this.tenantId,
			actor: this.actor,
		});
	}

	async summarizeSession(
		input: SummarizeSessionParams,
	): Promise<SummarizeSessionResult> {
		return this._post("/sessions/summarize", {
			...input,
			tenantId: this.tenantId,
			actor: this.actor,
		});
	}

	async updateWorkflowState(
		input: UpdateWorkflowStateParams,
	): Promise<UpdateWorkflowStateResult> {
		return this._put("/workflow-states", {
			...input,
			tenantId: this.tenantId,
			actor: this.actor,
		});
	}

	async recallByEntity(input: EntityRecallParams): Promise<EntityRecallResult> {
		return this._post("/entities/recall", {
			...input,
			tenantId: this.tenantId,
			actor: this.actor,
		});
	}

	async getMemoryById(memoryId: string): Promise<MemoryDetail> {
		return this._get<MemoryDetail>(`/memories/${encodeURIComponent(memoryId)}`);
	}

	async updateMemory(
		memoryId: string,
		input: UpdateMemoryParams,
	): Promise<UpdateMemoryResult> {
		return this._patch(`/memories/${encodeURIComponent(memoryId)}`, {
			...input,
			tenantId: this.tenantId,
			actor: this.actor,
		});
	}

	async deleteMemory(
		memoryId: string,
		input?: DeleteMemoryParams,
	): Promise<DeleteMemoryResult> {
		return this._delete(`/memories/${encodeURIComponent(memoryId)}`, {
			...input,
			tenantId: this.tenantId,
			actor: this.actor,
		});
	}

	async archiveMemory(
		memoryId: string,
		input?: ArchiveParams,
	): Promise<ArchiveMemoryResult> {
		return this._post(`/memories/${encodeURIComponent(memoryId)}/archive`, {
			...input,
			tenantId: this.tenantId,
			actor: this.actor,
		});
	}

	async assembleContext(input: AssembleContextParams): Promise<ContextBundle> {
		return this._post("/memories/context", {
			...input,
			tenantId: this.tenantId,
			actor: this.actor,
		});
	}

	async batchRemember(
		input: BatchRememberParams,
	): Promise<{ results: RememberResult[]; count: number }> {
		return this._post("/memories/batch", {
			...input,
			tenantId: this.tenantId,
			actor: this.actor,
		});
	}
}
