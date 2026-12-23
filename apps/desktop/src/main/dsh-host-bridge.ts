import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { BilingualSummary } from "../shared/bilingual.ts";

export type RecentWorkProjection = Pick<BilingualSummary, "id" | "goal" | "updatedAt" | "xhs" | "x">;
export interface DelegateProjection {
  readonly id: string;
  readonly draftId: string;
  readonly platform: string;
  readonly status: string;
  readonly updatedAt: string;
  readonly candidateTitle?: string;
  readonly candidateSummary?: string;
}
export interface ScheduleProjection {
  readonly id: string;
  readonly draftId: string;
  readonly platform: string;
  readonly plannedAt: string | null;
  readonly status: string;
}

export interface DshHostBridgeOperations {
  recentWorks(limit: number): Promise<readonly RecentWorkProjection[]>;
  listDelegates?(limit: number): Promise<readonly DelegateProjection[]>;
  proposeDelegatePause?(input: unknown): Promise<Record<string, unknown>>;
  proposeDelegateResume?(input: unknown): Promise<Record<string, unknown>>;
  proposeDelegateRevoke?(input: unknown): Promise<Record<string, unknown>>;
  proposeDelegateCreate?(input: unknown): Promise<Record<string, unknown>>;
  listSchedule?(limit: number): Promise<readonly ScheduleProjection[]>;
  proposeTaskCancel?(input: unknown): Promise<Record<string, unknown>>;
  listWorkCards?(input: unknown): Promise<Record<string, unknown>>;
  proposeWorkReorder?(input: unknown): Promise<Record<string, unknown>>;
  proposeWorkApprove?(input: unknown): Promise<Record<string, unknown>>;
  proposeWorkEdit?(input: unknown): Promise<Record<string, unknown>>;
}

const MAX_BODY_BYTES = 2_048;

async function boundedJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > MAX_BODY_BYTES) throw new Error("body too large");
    chunks.push(bytes);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as unknown;
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  const body = Buffer.from(JSON.stringify(value), "utf8");
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "content-length": String(body.length) });
  response.end(body);
}

/**
 * Main-process capability server. It listens on loopback only, requires a
 * per-service random bearer and exposes fixed read-only operations; it is not
 * a generic RPC, filesystem or network proxy for the model.
 */
export class DshHostBridge {
  readonly #operations: DshHostBridgeOperations;
  readonly #server;
  readonly #ready: Promise<void>;
  readonly #token = randomBytes(32).toString("hex");
  #closed = false;

  constructor(operations: DshHostBridgeOperations) {
    this.#operations = operations;
    this.#server = createServer((request, response) => { void this.#handle(request, response); });
    this.#ready = new Promise<void>((resolve, reject) => {
      this.#server.once("error", reject);
      this.#server.listen(0, "127.0.0.1", () => resolve());
    });
  }

  ready(): Promise<void> { return this.#ready; }
  get token(): string { return this.#token; }
  get endpoint(): string {
    const address = this.#server.address();
    if (!address || typeof address === "string") return "";
    return `http://127.0.0.1:${address.port}`;
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    await this.#ready.catch(() => undefined);
    await new Promise<void>((resolve) => {
      this.#server.close(() => resolve());
      this.#server.closeAllConnections?.();
    });
  }

  async #handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      const expected = Buffer.from(`Bearer ${this.#token}`, "utf8");
      const supplied = Buffer.from(request.headers.authorization ?? "", "utf8");
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
        sendJson(response, 401, { error: "UNAUTHORIZED" });
        return;
      }
      const route = request.method === "POST" ? request.url ?? "" : "";
      if (![
        "/v1/works/recent", "/v1/delegates/list",
        "/v1/delegates/pause", "/v1/delegates/resume", "/v1/delegates/revoke",
        "/v1/delegates/create",
        "/v1/schedule/list", "/v1/tasks/cancel",
        "/v1/works/cards", "/v1/works/reorder",
        "/v1/works/approve",
        "/v1/works/edit",
        "/v1/works/edit-title",
        "/v1/works/edit-tags",
        "/v1/works/import-delegate",
        "/v1/works/edit-card-caption",
        "/v1/works/edit-card-title",
      ].includes(route)) {
        sendJson(response, 404, { error: "NOT_FOUND" });
        return;
      }
      let payload: unknown;
      try { payload = await boundedJson(request); } catch {
        sendJson(response, 400, { error: "INVALID_ARGUMENTS" });
        return;
      }
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        sendJson(response, 400, { error: "INVALID_ARGUMENTS" });
        return;
      }
      const limit = (payload as Record<string, unknown>).limit ?? 5;
      if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 20) {
        sendJson(response, 400, { error: "INVALID_ARGUMENTS" });
        return;
      }
      if (route === "/v1/works/recent") {
        const works = await this.#operations.recentWorks(limit);
        sendJson(response, 200, { works: works.slice(0, limit) });
        return;
      }
      if (route === "/v1/delegates/pause") {
        if (!this.#operations.proposeDelegatePause) {
          sendJson(response, 404, { error: "NOT_FOUND" });
          return;
        }
        sendJson(response, 200, await this.#operations.proposeDelegatePause(payload));
        return;
      }
      if (route === "/v1/delegates/create") {
        if (!this.#operations.proposeDelegateCreate) { sendJson(response, 404, { error: "NOT_FOUND" }); return; }
        sendJson(response, 200, await this.#operations.proposeDelegateCreate(payload));
        return;
      }
      if (route === "/v1/delegates/resume" || route === "/v1/delegates/revoke") {
        const proposal = route.endsWith("/resume") ? this.#operations.proposeDelegateResume : this.#operations.proposeDelegateRevoke;
        if (!proposal) {
          sendJson(response, 404, { error: "NOT_FOUND" });
          return;
        }
        sendJson(response, 200, await proposal(payload));
        return;
      }
      if (route === "/v1/schedule/list") {
        if (!this.#operations.listSchedule) {
          sendJson(response, 404, { error: "NOT_FOUND" });
          return;
        }
        const schedule = await this.#operations.listSchedule(limit);
        sendJson(response, 200, { schedule: schedule.slice(0, limit) });
        return;
      }
      if (route === "/v1/tasks/cancel") {
        if (!this.#operations.proposeTaskCancel) {
          sendJson(response, 404, { error: "NOT_FOUND" });
          return;
        }
        sendJson(response, 200, await this.#operations.proposeTaskCancel(payload));
        return;
      }
      if (route === "/v1/works/cards") {
        if (!this.#operations.listWorkCards) { sendJson(response, 404, { error: "NOT_FOUND" }); return; }
        sendJson(response, 200, await this.#operations.listWorkCards(payload));
        return;
      }
      if (route === "/v1/works/reorder") {
        if (!this.#operations.proposeWorkReorder) { sendJson(response, 404, { error: "NOT_FOUND" }); return; }
        sendJson(response, 200, await this.#operations.proposeWorkReorder(payload));
        return;
      }
      if (route === "/v1/works/approve") {
        if (!this.#operations.proposeWorkApprove) { sendJson(response, 404, { error: "NOT_FOUND" }); return; }
        sendJson(response, 200, await this.#operations.proposeWorkApprove(payload));
        return;
      }
      if (route === "/v1/works/edit" || route === "/v1/works/edit-title" || route === "/v1/works/edit-tags" || route === "/v1/works/import-delegate" || route === "/v1/works/edit-card-caption" || route === "/v1/works/edit-card-title") {
        if (!this.#operations.proposeWorkEdit) { sendJson(response, 404, { error: "NOT_FOUND" }); return; }
        const field = route === "/v1/works/edit-title" ? "deckTitle" : route === "/v1/works/edit-tags" ? "tags" : route === "/v1/works/import-delegate" ? "delegateDraft" : route === "/v1/works/edit-card-caption" ? "caption" : route === "/v1/works/edit-card-title" ? "cardTitle" : undefined;
        sendJson(response, 200, await this.#operations.proposeWorkEdit(field ? { ...payload, field } : payload));
        return;
      }
      if (!this.#operations.listDelegates) {
        sendJson(response, 404, { error: "NOT_FOUND" });
        return;
      }
      const delegates = await this.#operations.listDelegates(limit);
      sendJson(response, 200, { delegates: delegates.slice(0, limit) });
    } catch {
      if (!response.headersSent) sendJson(response, 500, { error: "HOST_OPERATION_FAILED" });
    }
  }
}
