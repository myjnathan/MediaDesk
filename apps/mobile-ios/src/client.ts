import type {
  RemoteBriefing,
  RemoteDraft,
  RemoteSubagent,
} from "../../../packages/core/src/contracts/remote-api.ts";

const PAIR_TOKEN_HEADER = "X-MediaDesk-Pair-Token";

export interface MediaDeskIosClientOptions {
  baseUrl: string;
  pairToken: string;
}

export class MobileClientError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(`MobileClientError: ${status}: ${message}`);
    this.name = "MobileClientError";
    this.status = status;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeBaseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new MobileClientError(0, "invalid base url");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new MobileClientError(0, "base url must use http or https");
  }
  if (url.username.length > 0 || url.password.length > 0) {
    throw new MobileClientError(0, "base url must not embed credentials");
  }
  if (url.hostname.length === 0) {
    throw new MobileClientError(0, "base url must include a host");
  }
  return value.replace(/\/+$/, "");
}

export class MediaDeskIosClient {
  readonly #baseUrl: string;
  readonly #pairToken: string;

  constructor(options: MediaDeskIosClientOptions) {
    const pairToken = typeof options.pairToken === "string" ? options.pairToken.trim() : "";
    if (pairToken.length === 0) {
      throw new MobileClientError(0, "pair token is required");
    }
    this.#baseUrl = normalizeBaseUrl(options.baseUrl);
    this.#pairToken = pairToken;
  }

  async getBriefings(): Promise<RemoteBriefing[]> {
    const body = await this.#request("/v1/briefings", "GET");
    return this.#items<RemoteBriefing>(body);
  }

  async getLatestBriefing(): Promise<RemoteBriefing | null> {
    const body = await this.#request("/v1/briefings/latest", "GET");
    return body.item === undefined || body.item === null
      ? null
      : (body.item as RemoteBriefing);
  }

  async listDrafts(): Promise<RemoteDraft[]> {
    const body = await this.#request("/v1/drafts", "GET");
    return this.#items<RemoteDraft>(body);
  }

  async pushDraft(draftId: string): Promise<RemoteDraft> {
    const body = await this.#request(
      `/v1/drafts/${encodeURIComponent(draftId)}/push`,
      "POST",
    );
    return this.#item<RemoteDraft>(body);
  }

  async listSubagents(): Promise<RemoteSubagent[]> {
    const body = await this.#request("/v1/subagents", "GET");
    return this.#items<RemoteSubagent>(body);
  }

  async startSubagent(type: string, input?: unknown): Promise<RemoteSubagent> {
    const body = await this.#request("/v1/subagents", "POST", { type, input });
    return this.#item<RemoteSubagent>(body);
  }

  #items<T>(body: Record<string, unknown>): T[] {
    if (!Array.isArray(body.items)) {
      throw new MobileClientError(200, "invalid response");
    }
    return body.items as T[];
  }

  #item<T>(body: Record<string, unknown>): T {
    if (!isRecord(body.item)) {
      throw new MobileClientError(200, "invalid response");
    }
    return body.item as T;
  }

  async #request(
    path: string,
    method: string,
    payload?: unknown,
  ): Promise<Record<string, unknown>> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      [PAIR_TOKEN_HEADER]: this.#pairToken,
    };
    if (payload !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    let response: Response;
    try {
      response = await fetch(`${this.#baseUrl}${path}`, {
        method,
        headers,
        body: payload === undefined ? undefined : JSON.stringify(payload),
      });
    } catch {
      throw new MobileClientError(0, "request failed");
    }

    if (!response.ok) {
      throw new MobileClientError(
        response.status,
        `request failed with status ${response.status}`,
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(await response.text());
    } catch {
      throw new MobileClientError(response.status, "invalid response");
    }
    if (!isRecord(parsed)) {
      throw new MobileClientError(response.status, "invalid response");
    }
    return parsed;
  }
}
