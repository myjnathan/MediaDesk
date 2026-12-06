import { McpClientError, redactSecrets } from "./errors.ts";
import { resolvePreset } from "./presets.ts";
import {
  createMcpTransport,
  type McpTransport,
  type McpTransportOptions,
} from "./transports.ts";
import type {
  McpDraft,
  McpDraftRequest,
  McpServerConfig,
  McpServerSummary,
  McpToolDescriptor,
  McpVaultLike,
} from "./types.ts";

export interface McpClientManagerOptions {
  vault?: McpVaultLike;
  now?: () => Date;
  requestTimeoutMs?: number;
  fetchImpl?: typeof fetch;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHttpUrl(value: unknown): boolean {
  if (typeof value !== "string" || value.trim().length === 0) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function validateConfig(config: McpServerConfig): void {
  if (!isRecord(config)) {
    throw new McpClientError("invalid_config", "server configuration must be an object");
  }
  if (!isNonEmptyString(config.id)) {
    throw new McpClientError("invalid_config", "server id must be a non-empty string");
  }
  if (!isNonEmptyString(config.name)) {
    throw new McpClientError(
      "invalid_config",
      `server ${config.id} must have a display name`,
    );
  }
  if (config.transport === "stdio") {
    if (!isNonEmptyString(config.command)) {
      throw new McpClientError(
        "invalid_config",
        `stdio server ${config.id} requires a command`,
      );
    }
    return;
  }
  if (config.transport === "http") {
    if (!isHttpUrl(config.url)) {
      throw new McpClientError(
        "invalid_config",
        `http server ${config.id} requires an http(s) url`,
      );
    }
    return;
  }
  throw new McpClientError(
    "invalid_config",
    `server ${config.id} has an unsupported transport`,
  );
}

function toolErrorText(result: Record<string, unknown>): string {
  if (!Array.isArray(result.content)) return "";
  return result.content
    .map((block) => (isRecord(block) && typeof block.text === "string" ? block.text : ""))
    .filter((text) => text.trim().length > 0)
    .join("; ");
}

export class McpClientManager {
  readonly #servers = new Map<string, McpServerConfig>();
  readonly #transports = new Map<string, McpTransport>();
  readonly #connecting = new Map<string, Promise<McpTransport>>();
  readonly #vault: McpVaultLike | undefined;
  readonly #now: () => Date;
  readonly #transportOptions: McpTransportOptions;

  constructor(options: McpClientManagerOptions = {}) {
    this.#vault = options.vault;
    this.#now = options.now ?? (() => new Date());
    this.#transportOptions = {
      fetchImpl: options.fetchImpl ?? globalThis.fetch,
      requestTimeoutMs: options.requestTimeoutMs ?? 30_000,
    };
  }

  registerServer(config: McpServerConfig): McpServerSummary {
    validateConfig(config);
    if (this.#servers.has(config.id)) {
      throw new McpClientError(
        "duplicate_server",
        `server ${config.id} is already registered`,
      );
    }
    this.#servers.set(config.id, { ...config });
    return this.#summary(config);
  }

  listServers(): McpServerSummary[] {
    return [...this.#servers.values()].map((config) => this.#summary(config));
  }

  async listTools(serverId: string): Promise<McpToolDescriptor[]> {
    const result = await this.#request(serverId, "tools/list", {});
    if (!isRecord(result) || !Array.isArray(result.tools)) {
      throw new McpClientError(
        "invalid_response",
        `server ${serverId} returned an invalid tool list`,
      );
    }
    const tools: McpToolDescriptor[] = [];
    for (const entry of result.tools) {
      if (!isRecord(entry) || !isNonEmptyString(entry.name)) continue;
      const tool: McpToolDescriptor = { name: entry.name };
      if (typeof entry.description === "string") tool.description = entry.description;
      if (entry.inputSchema !== undefined) tool.inputSchema = entry.inputSchema;
      tools.push(tool);
    }
    return tools;
  }

  async callTool(
    serverId: string,
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<unknown> {
    if (!isNonEmptyString(name)) {
      throw new McpClientError("invalid_request", "tool name must be a non-empty string");
    }
    const result = await this.#request(serverId, "tools/call", { name, arguments: args });
    if (isRecord(result) && result.isError === true) {
      const detail = toolErrorText(result) || `tool ${name} failed`;
      throw new McpClientError(
        "tool_error",
        redactSecrets(`server ${serverId} ${detail}`, [this.#tokenOf(serverId)]),
      );
    }
    return result;
  }

  async fetchDocumentAsDraft(request: McpDraftRequest): Promise<McpDraft> {
    const config = this.#servers.get(request.serverId);
    if (!config) {
      throw new McpClientError(
        "unknown_server",
        `server ${request.serverId} is not registered`,
      );
    }
    const preset = resolvePreset(
      request.preset ?? config.preset,
      config.id,
      config.name,
    );
    if (!preset) {
      throw new McpClientError(
        "unsupported_preset",
        `server ${request.serverId} has no supported content preset`,
      );
    }

    const result = await this.callTool(
      config.id,
      preset.fetchTool,
      preset.buildFetchArguments({ documentId: request.documentId, title: request.title }),
    );

    return preset.parseDraft(result, {
      serverId: config.id,
      documentId: request.documentId,
      fetchedAt: this.#now().toISOString(),
      fallbackTitle: request.title,
    });
  }

  async close(): Promise<void> {
    const pending = [...this.#connecting.values()];
    const transports = [...this.#transports.values()];
    this.#connecting.clear();
    this.#transports.clear();
    for (const transport of transports) transport.close();
    const settled = await Promise.allSettled(pending);
    for (const outcome of settled) {
      if (outcome.status === "fulfilled") outcome.value.close();
    }
  }

  #summary(config: McpServerConfig): McpServerSummary {
    const summary: McpServerSummary = {
      id: config.id,
      name: config.name,
      transport: config.transport,
      configured: !config.vaultKeyId || this.#resolveToken(config) !== null,
    };
    if (config.preset) summary.preset = config.preset;
    return summary;
  }

  #resolveToken(config: McpServerConfig): string | null {
    if (!config.vaultKeyId || !this.#vault) return null;
    const secret = this.#vault.getSecret(config.vaultKeyId);
    return typeof secret === "string" ? secret : null;
  }

  #tokenOf(serverId: string): string | null {
    const config = this.#servers.get(serverId);
    return config ? this.#resolveToken(config) : null;
  }

  async #request(
    serverId: string,
    method: string,
    params: Record<string, unknown>,
  ): Promise<unknown> {
    const config = this.#servers.get(serverId);
    if (!config) {
      throw new McpClientError("unknown_server", `server ${serverId} is not registered`);
    }
    const transport = await this.#transport(config);
    try {
      return await transport.request(method, params);
    } catch (error) {
      throw this.#wrap(config, error);
    }
  }

  async #transport(config: McpServerConfig): Promise<McpTransport> {
    const existing = this.#transports.get(config.id);
    if (existing) return existing;
    const pending = this.#connecting.get(config.id);
    if (pending) return pending;

    const connection = this.#connect(config).then(
      (transport) => {
        this.#connecting.delete(config.id);
        this.#transports.set(config.id, transport);
        return transport;
      },
      (error: unknown) => {
        this.#connecting.delete(config.id);
        throw error;
      },
    );
    this.#connecting.set(config.id, connection);
    return connection;
  }

  async #connect(config: McpServerConfig): Promise<McpTransport> {
    const token = this.#resolveToken(config);
    if (config.vaultKeyId && token === null) {
      throw new McpClientError(
        "missing_credential",
        `server ${config.id} has no credential stored in the vault`,
      );
    }

    let transport: McpTransport;
    try {
      transport = createMcpTransport(config, { token }, this.#transportOptions);
    } catch (error) {
      throw this.#wrap(config, error);
    }

    try {
      await transport.request("initialize", {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "MediaDesk", version: "0.1.0" },
      });
      transport.notify("notifications/initialized");
    } catch (error) {
      transport.close();
      throw this.#wrap(config, error);
    }
    return transport;
  }

  #wrap(config: McpServerConfig, error: unknown): McpClientError {
    if (error instanceof McpClientError) return error;
    const detail = error instanceof Error ? error.message : String(error);
    return new McpClientError(
      "transport_error",
      redactSecrets(`server ${config.id} failed: ${detail}`, [this.#resolveToken(config)]),
    );
  }
}
