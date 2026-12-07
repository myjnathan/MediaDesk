import type {
  RemoteBriefing,
  RemoteDraft,
} from "../../../packages/core/src/contracts/remote-api.ts";

export class PwaApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(`PwaApiError: ${status}: ${code}`);
    this.name = "PwaApiError";
    this.status = status;
    this.code = code;
  }
}

export interface RemoteRewriteResult {
  item: RemoteDraft;
  previousMarkdown: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export class PwaApiClient {
  readonly #baseUrl: string;
  readonly #token: string;

  constructor(baseUrl: string, token: string) {
    this.#baseUrl = baseUrl.replace(/\/+$/, "");
    this.#token = token;
  }

  async latestBriefing(): Promise<RemoteBriefing | null> {
    const body = await this.#request("/v1/briefings/latest", "GET");
    return isRecord(body.item) ? (body.item as unknown as RemoteBriefing) : null;
  }

  async listDrafts(): Promise<RemoteDraft[]> {
    const body = await this.#request("/v1/drafts", "GET");
    if (!Array.isArray(body.items)) throw new PwaApiError(200, "invalid_response");
    return body.items as RemoteDraft[];
  }

  async rewriteDraft(draftId: string, instruction: string): Promise<RemoteRewriteResult> {
    const body = await this.#request(
      `/v1/drafts/${encodeURIComponent(draftId)}/rewrite`,
      "POST",
      { instruction },
    );
    if (!isRecord(body.item)) throw new PwaApiError(200, "invalid_response");
    return {
      item: body.item as unknown as RemoteDraft,
      previousMarkdown:
        typeof body.previousMarkdown === "string" ? body.previousMarkdown : "",
    };
  }

  async pushDraft(draftId: string): Promise<RemoteDraft> {
    const body = await this.#request(
      `/v1/drafts/${encodeURIComponent(draftId)}/push`,
      "POST",
    );
    if (!isRecord(body.item)) throw new PwaApiError(200, "invalid_response");
    return body.item as unknown as RemoteDraft;
  }

  async #request(
    path: string,
    method: string,
    payload?: unknown,
  ): Promise<Record<string, unknown>> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      Authorization: `Bearer ${this.#token}`,
    };
    if (payload !== undefined) headers["Content-Type"] = "application/json";

    let response: Response;
    try {
      response = await fetch(`${this.#baseUrl}${path}`, {
        method,
        headers,
        body: payload === undefined ? undefined : JSON.stringify(payload),
      });
    } catch {
      throw new PwaApiError(0, "network_error");
    }

    let parsed: unknown = null;
    try {
      parsed = await response.json();
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      const code =
        isRecord(parsed) && typeof parsed.error === "string"
          ? parsed.error
          : `http_${response.status}`;
      throw new PwaApiError(response.status, code);
    }
    if (!isRecord(parsed)) throw new PwaApiError(response.status, "invalid_response");
    return parsed;
  }
}
