import type { RemoteBriefing, RemoteDraft } from "../../core/src/contracts/remote-api.ts";
import type { DshRuntimePort } from "./plugin.ts";

export interface CompanionRuntimeOptions {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
}

export class CompanionApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(`CompanionApiError: ${code}: ${message}`);
    this.name = "CompanionApiError";
    this.code = code;
    this.status = status;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createCompanionRuntimePort(options: CompanionRuntimeOptions): DshRuntimePort {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  if (baseUrl.length === 0) {
    throw new Error("companion server URL is required");
  }
  if (options.apiKey.trim().length === 0) {
    throw new Error("companion API key is required");
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${options.apiKey}`,
  };

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await fetchImpl(`${baseUrl}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    let payload: unknown = null;
    if (text.length > 0) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = text;
      }
    }
    if (!response.ok) {
      const code =
        isRecord(payload) && typeof payload.error === "string"
          ? payload.error
          : `http_${response.status}`;
      throw new CompanionApiError(
        code,
        response.status,
        `MediaDesk companion responded with ${response.status}`,
      );
    }
    return payload as T;
  }

  const port: DshRuntimePort = {
    async syncPlatforms(platforms) {
      const result = await call<{ items: Array<{ platform: string }> }>("POST", "/v1/sync", {
        platforms,
      });
      return result.items;
    },
    async importMcpDraft(input) {
      const result = await call<{ item: RemoteDraft }>("POST", "/v1/mcp/import", {
        serverId: input.serverId,
        documentId: input.documentId,
      });
      return result.item;
    },
    async generateBriefing() {
      const result = await call<{ item: RemoteBriefing }>("POST", "/v1/briefings/generate", {});
      return result.item;
    },
    async pushDraft(draftId) {
      const result = await call<{ item: RemoteDraft }>(
        "POST",
        `/v1/drafts/${encodeURIComponent(draftId)}/push`,
        {},
      );
      return result.item;
    },
  };

  return port;
}
