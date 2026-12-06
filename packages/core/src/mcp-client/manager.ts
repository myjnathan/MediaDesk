import { hasUnresolvedSecrets, resolveConfigSecrets, isSensitiveField } from "./config.ts";
import { McpClientError, redactSecrets } from "./errors.ts";
import { resolvePreset } from "./presets.ts";
import { isWriteCapableTool } from "./pull-only.ts";
import {
  createMcpTransport,
  type McpTransport,
  type McpTransportOptions,
  type TransportSecret,
} from "./transports.ts";
import type {
  McpConnectionStatus,
  McpConnectionTestResult,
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
  testTimeoutMs?: number;
  fetchImpl?: typeof fetch;
  createTransport?: (
    config: McpServerConfig,
    secret: TransportSecret,
    options: McpTransportOptions,
  ) => McpTransport;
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
  if (
    config.transport === "http" ||
    config.transport === "sse" ||
    config.transport === "streamableHttp"
  ) {
    if (!isHttpUrl(config.url)) {
      throw new McpClientError(
        "invalid_config",
        `${config.transport} server ${config.id} requires an http(s) url`,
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
  readonly #epoch = new Map<string, number>();
  readonly #secrets = new Map<string, string[]>();
  readonly #toolCache = new Map<string, Map<string, McpToolDescriptor>>();
  readonly #vault: McpVaultLike | undefined;
  readonly #now: () => Date;
  readonly #transportOptions: McpTransportOptions;
  readonly #testTimeoutMs: number;
  readonly #createTransport: NonNullable<McpClientManagerOptions["createTransport"]>;

  constructor(options: McpClientManagerOptions = {}) {
    this.#vault = options.vault;
    this.#now = options.now ?? (() => new Date());
    this.#transportOptions = {
      fetchImpl: options.fetchImpl ?? globalThis.fetch,
      requestTimeoutMs: options.requestTimeoutMs ?? 30_000,
    };
    this.#testTimeoutMs = options.testTimeoutMs ?? 10_000;
    this.#createTransport = options.createTransport ?? createMcpTransport;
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

  upsertServer(config: McpServerConfig): McpServerSummary {
    validateConfig(config);
    this.#closeTransport(config.id);
    this.#servers.set(config.id, { ...config });
    return this.#summary(config);
  }

  removeServer(id: string): boolean {
    this.#closeTransport(id);
    return this.#servers.delete(id);
  }

  listConfigs(): McpServerConfig[] {
    return [...this.#servers.values()].map((config) => ({
      ...config,
      ...(config.args ? { args: [...config.args] } : {}),
      ...(config.env ? { env: { ...config.env } } : {}),
      ...(config.headers ? { headers: { ...config.headers } } : {}),
    }));
  }

  listServers(): McpServerSummary[] {
    return [...this.#servers.values()].map((config) => this.#summary(config));
  }

  async listTools(serverId: string): Promise<McpToolDescriptor[]> {
    const result = await this.#request(serverId, "tools/list", {});
    const tools = this.#parseTools(result, serverId);
    this.#toolCache.set(serverId, new Map(tools.map((tool) => [tool.name, tool])));
    return tools;
  }

  async testConnection(serverId: string): Promise<McpConnectionTestResult> {
    const config = this.#servers.get(serverId);
    if (!config) {
      throw new McpClientError("unknown_server", `server ${serverId} is not registered`);
    }
    const startedAt = Date.now();
    let transport: McpTransport | undefined;
    try {
      const token = this.#resolveToken(config);
      if (config.vaultKeyId && token === null) {
        return { status: "auth_failed", toolCount: 0, tools: [], elapsedMs: 0 };
      }
      const resolved = resolveConfigSecrets(config, this.#vault ?? { getSecret: () => null });
      transport = this.#createTransport(resolved, { token }, {
        ...this.#transportOptions,
        requestTimeoutMs: this.#testTimeoutMs,
      });
      await transport.request("initialize", {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "MediaDesk", version: "0.1.0" },
      });
      transport.notify("notifications/initialized");
      const result = await transport.request("tools/list", {});
      const tools = this.#parseTools(result, serverId);
      return {
        status: "connected",
        toolCount: tools.length,
        tools,
        elapsedMs: Date.now() - startedAt,
      };
    } catch (error) {
      return {
        status: this.#connectionStatus(error),
        toolCount: 0,
        tools: [],
        elapsedMs: Date.now() - startedAt,
      };
    } finally {
      transport?.close();
    }
  }

  #parseTools(result: unknown, serverId: string): McpToolDescriptor[] {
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
      tool.enabled = !isWriteCapableTool(tool);
      tools.push(tool);
    }
    return tools;
  }

  #connectionStatus(error: unknown): McpConnectionStatus {
    if (error instanceof McpClientError) {
      if (error.status === 401 || error.status === 403) return "auth_failed";
      switch (error.code) {
        case "timeout":
          return "timeout";
        case "spawn_failed":
        case "stdin_closed":
          return "spawn_failed";
        case "rpc_error":
          return "rpc_error";
        case "invalid_response":
          return "invalid_response";
        default:
          return "network_error";
      }
    }
    return "network_error";
  }

  async callTool(
    serverId: string,
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<unknown> {
    if (!isNonEmptyString(name)) {
      throw new McpClientError("invalid_request", "tool name must be a non-empty string");
    }
    const cached = this.#toolCache.get(serverId)?.get(name);
    if (isWriteCapableTool(cached ?? { name })) {
      throw new McpClientError(
        "pull_only_blocked",
        `tool ${name} is disabled by the pull-only policy`,
      );
    }
    const result = await this.#request(serverId, "tools/call", { name, arguments: args });
    if (isRecord(result) && result.isError === true) {
      const detail = toolErrorText(result) || `tool ${name} failed`;
      throw new McpClientError(
        "tool_error",
        redactSecrets(`server ${serverId} ${detail}`, this.#redactionSecrets(serverId)),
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
    this.#secrets.clear();
    this.#toolCache.clear();
    for (const transport of transports) transport.close();
    const settled = await Promise.allSettled(pending);
    for (const outcome of settled) {
      if (outcome.status === "fulfilled") outcome.value.close();
    }
  }

  #closeTransport(id: string): void {
    this.#epoch.set(id, (this.#epoch.get(id) ?? 0) + 1);
    const transport = this.#transports.get(id);
    if (transport) {
      transport.close();
      this.#transports.delete(id);
    }
    this.#secrets.delete(id);
    this.#toolCache.delete(id);
    this.#connecting.delete(id);
  }

  #redactionSecrets(serverId: string): string[] {
    return [this.#tokenOf(serverId) ?? "", ...(this.#secrets.get(serverId) ?? [])];
  }

  #collectSecrets(config: McpServerConfig, token: string | null): string[] {
    const secrets: string[] = [];
    if (typeof token === "string" && token.length > 0) secrets.push(token);
    for (const scope of ["env", "headers"] as const) {
      const record = config[scope];
      if (!record) continue;
      for (const [field, value] of Object.entries(record)) {
        if (typeof value !== "string" || !isSensitiveField(field)) continue;
        secrets.push(value);
        const bearer = value.match(/^Bearer\s+(.+)$/i);
        if (bearer) secrets.push(bearer[1]);
      }
    }
    return secrets;
  }

  #credentialPreview(config: McpServerConfig): string | undefined {
    const previews = this.#vault?.listPreviews?.();
    if (!previews) return undefined;
    const owned = config.vaultKeyId
      ? previews.find((preview) => preview.keyId === config.vaultKeyId)
      : previews.find((preview) => preview.keyId.startsWith(`mcp:${config.id}:`));
    return owned?.prefix;
  }

  #summary(config: McpServerConfig): McpServerSummary {
    const tokenResolved = !config.vaultKeyId || this.#resolveToken(config) !== null;
    const placeholdersResolved = !hasUnresolvedSecrets(
      config,
      this.#vault ?? { getSecret: () => null },
    );
    const summary: McpServerSummary = {
      id: config.id,
      name: config.name,
      transport: config.transport,
      configured: tokenResolved && placeholdersResolved,
    };
    if (config.preset) summary.preset = config.preset;
    const preview = this.#credentialPreview(config);
    if (preview) summary.credentialPreview = preview;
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

    const epoch = this.#epoch.get(config.id) ?? 0;
    const connection = this.#connect(config).then(
      (transport) => {
        if ((this.#epoch.get(config.id) ?? 0) !== epoch) {
          transport.close();
          const current = this.#servers.get(config.id);
          if (!current) {
            throw new McpClientError(
              "unknown_server",
              `server ${config.id} was removed during connect`,
            );
          }
          return this.#transport(current);
        }
        this.#connecting.delete(config.id);
        this.#transports.set(config.id, transport);
        return transport;
      },
      (error: unknown) => {
        if ((this.#epoch.get(config.id) ?? 0) === epoch) {
          this.#connecting.delete(config.id);
        }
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

    let resolved: McpServerConfig;
    try {
      resolved = resolveConfigSecrets(
        config,
        this.#vault ?? { getSecret: () => null },
      );
    } catch (error) {
      throw this.#wrap(config, error);
    }
    this.#secrets.set(config.id, this.#collectSecrets(resolved, token));

    let transport: McpTransport;
    try {
      transport = this.#createTransport(resolved, { token }, this.#transportOptions);
    } catch (error) {
      const wrapped = this.#wrap(config, error);
      this.#secrets.delete(config.id);
      throw wrapped;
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
      const wrapped = this.#wrap(config, error);
      this.#secrets.delete(config.id);
      throw wrapped;
    }
    return transport;
  }

  #wrap(config: McpServerConfig, error: unknown): McpClientError {
    const secrets = this.#redactionSecrets(config.id);
    if (error instanceof McpClientError) {
      return new McpClientError(error.code, redactSecrets(error.detail, secrets));
    }
    const detail = error instanceof Error ? error.message : String(error);
    return new McpClientError(
      "transport_error",
      redactSecrets(`server ${config.id} failed: ${detail}`, secrets),
    );
  }
}
