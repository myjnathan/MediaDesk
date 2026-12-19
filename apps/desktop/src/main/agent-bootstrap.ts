// Builds and caches the Pi Agent runtime behind the Workshop chat. The model is
// derived from BYOK settings and rebuilt when provider, model, base URL or
// temperature moves. The API key is read live from the vault inside
// getApiKey(), so it is never copied onto the model or the cache.

import type { AgentTool } from "@mariozechner/pi-agent-core";
import {
  MediaDeskToolError,
  createMediaDeskTools,
  searchDraftsInStorage,
} from "../../../../packages/core/src/agent/mediadesk-tools.ts";
import type {
  MediaDeskMcpDocument,
  MediaDeskMcpSource,
  MediaDeskNextSlot,
  MediaDeskScheduleEntry,
  MediaDeskToolHost,
} from "../../../../packages/core/src/agent/mediadesk-tools.ts";
import { buildHarnessSystemPrompt } from "../../../../packages/core/src/agent/harness-prompt.ts";
import { createMediaDeskCliTool } from "../../../../packages/core/src/agent/mediadesk-cli-tool.ts";
import { createDynamicMcpAgentTools } from "../../../../packages/core/src/agent/mcp-dynamic-tools.ts";
import {
  createMediaDeskMultimodalTools,
  type MediaDeskMultimodalHost,
} from "../../../../packages/core/src/agent/multimodal-tools.ts";
import type { CliHost } from "../../../../packages/core/src/cli/index.ts";
import { PiAgentRuntime } from "../../../../packages/core/src/agent/pi-agent-runtime.ts";
import { resolvePiModel } from "../../../../packages/core/src/agent/pi-model.ts";
import type { PiModelResolution } from "../../../../packages/core/src/agent/pi-model.ts";
import { MediaDeskRuntimeError } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import type { MediaDeskRuntime } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import type { McpClientManager } from "../../../../packages/core/src/mcp-client/manager.ts";
import type { UpcomingSlot } from "../../../../packages/core/src/schedule/types.ts";
import type { ScheduleItem } from "../../../../packages/core/src/schedule/types.ts";
import { isDraftTarget } from "../../../../packages/core/src/studio/draft-first.ts";
import type { DraftTargetPlatform } from "../../../../packages/core/src/studio/draft-first.ts";
import type { StorageDriver } from "../../../../packages/core/src/storage/storage-driver.ts";
import type { IpcErrorCode } from "../shared/ipc-contract.ts";
import { STUDIO_STYLE_KEY, readLlmSettings } from "./studio-support.ts";
import type { SecretReader } from "./studio-support.ts";

export class AgentSetupError extends Error {
  readonly code: IpcErrorCode;

  constructor(code: IpcErrorCode, message: string) {
    super(message);
    this.name = "AgentSetupError";
    this.code = code;
  }
}

export interface AgentBootstrapDeps {
  vault: SecretReader;
  storage: StorageDriver;
  runtime: MediaDeskRuntime;
  mcp?: McpClientManager;
  scheduleStore?: { list(): Promise<ScheduleItem[]> };
  scheduleQueue?: {
    preview(platform: DraftTargetPlatform, count?: number): Promise<UpcomingSlot[]>;
  };
  now?: () => Date;
  tools?: AgentTool<any>[];
  cliHost?: CliHost | null;
  multimodalHost?: MediaDeskMultimodalHost | null;
}

function createToolHost(deps: AgentBootstrapDeps): MediaDeskToolHost {
  const { runtime } = deps;
  const listDrafts = async () =>
    (await runtime.listDrafts()).map((draft) => ({
      id: draft.id,
      title: draft.title,
      status: draft.status,
      updatedAt: draft.updatedAt,
    }));

  return {
    async listDrafts() {
      return listDrafts();
    },
    async getDraft(draftId: string) {
      try {
        return await runtime.getDraft(draftId);
      } catch (error) {
        if (error instanceof MediaDeskRuntimeError && error.code === "draft_not_found") return null;
        throw error;
      }
    },
    async searchDrafts(query: string, limit: number) {
      return searchDraftsInStorage(deps.storage, await listDrafts(), query, limit);
    },
    async readStyle() {
      return (await deps.storage.readText(STUDIO_STYLE_KEY)) ?? "";
    },
    async listSchedule(): Promise<MediaDeskScheduleEntry[]> {
      if (!deps.scheduleStore) return [];
      return (await deps.scheduleStore.list()).map((item) => ({
        id: item.id,
        draftId: item.draftId,
        platform: item.platform,
        plannedAt: item.plannedAt,
        status: item.status,
      }));
    },
    async suggestNextSlot(platform: string): Promise<MediaDeskNextSlot | null> {
      if (!deps.scheduleQueue || !isDraftTarget(platform)) return null;
      const slot = (await deps.scheduleQueue.preview(platform, 1))[0];
      if (!slot) return null;
      const result: MediaDeskNextSlot = { plannedAt: slot.plannedAt, platform };
      if (slot.timezone) result.timezone = slot.timezone;
      return result;
    },
    async listMcpSources(): Promise<MediaDeskMcpSource[]> {
      if (!deps.mcp) return [];
      return deps.mcp.listServers().map((server) => ({
        id: server.id,
        name: server.name,
        transport: server.transport,
        configured: server.configured,
      }));
    },
    async pullMcpDocument(sourceId: string, documentId: string): Promise<MediaDeskMcpDocument> {
      if (!deps.mcp) {
        throw new MediaDeskToolError("mcp_unavailable", "MCP is not configured");
      }
      const draft = await deps.mcp.fetchDocumentAsDraft({ serverId: sourceId, documentId });
      const document: MediaDeskMcpDocument = {
        sourceId,
        documentId,
        title: draft.title,
        markdown: draft.markdown,
      };
      if (draft.url) document.url = draft.url;
      return document;
    },
  };
}

export interface AgentRuntimeHandle {
  runtime: PiAgentRuntime;
  resolution: PiModelResolution;
}

export class AgentRuntimeCache {
  readonly #deps: AgentBootstrapDeps;
  #runtime: PiAgentRuntime | null = null;
  #resolution: PiModelResolution | null = null;
  #signature: string | null = null;

  constructor(deps: AgentBootstrapDeps) {
    this.#deps = deps;
  }

  get(): AgentRuntimeHandle {
    const settings = readLlmSettings(this.#deps.vault);
    if (!settings || settings.apiKey.trim().length === 0) {
      throw new AgentSetupError("MISSING_API_KEY", "LLM API key is not configured");
    }
    if (settings.model.trim().length === 0) {
      throw new AgentSetupError("INVALID_LLM_CONFIG", "LLM model is not configured");
    }
    const resolution = resolvePiModel({
      ...settings,
      ...(settings.customHeaders ? { headers: settings.customHeaders } : {}),
    });
    const mcpSignature = this.#deps.mcp
      ? this.#deps.mcp
          .listCachedTools()
          .map((entry) => `${entry.serverId}:${entry.tool.name}`)
          .sort()
          .join(",")
      : "";
    const signature = [
      resolution.provider,
      resolution.model.api,
      resolution.model.id,
      resolution.model.baseUrl,
      String(settings.temperature),
      JSON.stringify(settings.customHeaders ?? {}),
      mcpSignature,
    ].join("|");
    if (this.#runtime && this.#resolution && this.#signature === signature) {
      return { runtime: this.#runtime, resolution: this.#resolution };
    }
    if (this.#runtime) void this.#runtime.close();
    const baseTools = this.#deps.tools ?? createMediaDeskTools(createToolHost(this.#deps));
    let tools = baseTools;
    if (!this.#deps.tools) {
      if (this.#deps.cliHost) tools = [...tools, createMediaDeskCliTool(this.#deps.cliHost)];
      if (this.#deps.multimodalHost) tools = [...tools, ...createMediaDeskMultimodalTools(this.#deps.multimodalHost)];
      if (this.#deps.mcp) tools = [...tools, ...createDynamicMcpAgentTools(this.#deps.mcp)];
    }
    const runtime = new PiAgentRuntime({
      storage: this.#deps.storage,
      model: resolution.model,
      tools,
      systemPrompt: buildHarnessSystemPrompt({
        cliAvailable: Boolean(this.#deps.cliHost),
        multimodalAvailable: Boolean(this.#deps.multimodalHost),
      }),
      getApiKey: () => readLlmSettings(this.#deps.vault)?.apiKey,
    });
    this.#runtime = runtime;
    this.#resolution = resolution;
    this.#signature = signature;
    return { runtime, resolution };
  }

  /** The cached runtime without building one; used by abort/reset. */
  peek(): PiAgentRuntime | null {
    return this.#runtime;
  }

  async close(): Promise<void> {
    const runtime = this.#runtime;
    this.#runtime = null;
    this.#resolution = null;
    this.#signature = null;
    await runtime?.close();
  }
}
