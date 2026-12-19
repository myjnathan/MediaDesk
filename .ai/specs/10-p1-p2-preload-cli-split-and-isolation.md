# Phase 10 (Report Roadmap P1 & P2): Preload Domain Surface, CLI Read/Write Split, Unified Agent Chat & UtilityProcess Worker Bridge

> Source: `mediadesk_research_report.md` Section 4.2 P1.1 & P1.2
> Methodology: PAI AI-Native Engineering Playbook (parameter-exact spec -> Claude Code -> 8-gate `verify.sh`)

## 1. Non-Negotiable Invariants
- Preserve `IPC_CHANNELS.length === 190`, `IPC_ERROR_CODES` consistency, and `createMediaDeskTools(host).length === 12`.
- Keep EVERY `.ts`/`.tsx`/`.mjs` source file `<= 400` LOC and every test file `<= 500` LOC.
- ZERO empty `catch {}` blocks; ZERO Electron imports in `packages/core/`; ZERO unused exports (`knip` clean).
- 100% backward compatibility with existing `window.creatorhub.invoke` / `on` renderer calls and all 1,131 existing unit tests + Playwright E2E smoke.

---

## 2. P1-A: Preload Domain-Scoped Minimal Surface (`apps/desktop/src/preload/`)

### 2.1 `apps/desktop/src/preload/domain-surface.ts` (NEW, `<= 135` LOC)
Define typed, frozen, domain-scoped namespaces that ONLY dispatch channels belonging to their own prefix allowlist:
```ts
export type PreloadDomainKey =
  | "workspace"
  | "studio"
  | "agent"
  | "cli"
  | "platforms"
  | "schedule"
  | "accounts"
  | "mcp"
  | "media"
  | "companion";

export interface DomainInvoker {
  readonly invoke: (action: string, payload?: unknown) => Promise<unknown>;
  readonly channels: readonly string[];
}

export type CreatorHubDomainSurface = Readonly<Record<PreloadDomainKey, DomainInvoker>>;

export function createDomainSurface(
  rawInvoke: (channel: string, payload?: unknown) => Promise<unknown>,
): CreatorHubDomainSurface;
```
Exact domain prefix mapping:
- `workspace`: `["workspace:", "briefing:", "ideas:", "goals:", "analytics:", "templates:", "calendar:", "library:", "import:", "review:", "links:", "automation:", "viral-topics:"]`
- `studio`: `["studio:"]`
- `agent`: `["agent:"]`
- `cli`: `["cli:"]`
- `platforms`: `["platforms:", "x:"]`
- `schedule`: `["schedule:", "evergreen:", "content-mix:"]`
- `accounts`: `["vault:", "llm:", "billing:", "apikeys:", "muse:"]`
- `mcp`: `["mcp:"]`
- `media`: `["media:"]`
- `companion`: `["companion:", "tailremote:"]`

Each `domain.invoke(action, payload)`:
- Resolves full channel: if `action` already contains `":"`, validates it starts with one of the domain's allowed prefixes AND `isIpcChannel(action)`; otherwise prefixes with `${primaryPrefix}${action}` (e.g. `domains.cli.invoke("exec", { command })` → `"cli:exec"`).
- Rejects cross-domain calls immediately with `{ ok: false, error: { code: "UNKNOWN_CHANNEL", message: "Channel outside domain scope" } }` WITHOUT ever calling `ipcRenderer.invoke`!

### 2.2 `apps/desktop/src/preload/index.ts` (keep `<= 95` LOC)
- Extend `CreatorHubBridge` with `readonly domains: CreatorHubDomainSurface;`.
- Freeze both top-level bridge and every domain object (`Object.freeze`).
- Keep `invoke(channel, payload)` and `on(channel, listener)` strictly validated via `isIpcChannel` / `isIpcEventChannel` so all renderer code and E2E tests stay 100% compatible while new domain callers can use `window.creatorhub.domains.<domain>.invoke(...)`.

---

## 3. P1-B: `mediadesk_cli` Read/Write Tool Separation (`packages/core/src/agent/mediadesk-cli-tool.ts`)

### 3.1 `packages/core/src/agent/mediadesk-cli-tool.ts` (`<= 160` LOC)
Keep `MEDIADESK_CLI_TOOL_NAME = "mediadesk_cli"` and `createMediaDeskCliTool(host)` 100% intact for backward compatibility, AND add clean read/write separation exports:
```ts
export const MEDIADESK_CLI_READ_TOOL_NAME = "mediadesk_cli_read";
export const MEDIADESK_CLI_WRITE_TOOL_NAME = "mediadesk_cli_write";

export type CliCommandAccessLevel = "read" | "write" | "destructive";

export interface CliCommandClassification {
  level: CliCommandAccessLevel;
  domain: string;
  subcommand: string;
}

export function classifyCliCommand(command: string): CliCommandClassification;

export function createMediaDeskCliSplitTools(
  host: CliHost,
  options?: { allowDestructive?: boolean },
): [AgentTool<any, CliResult>, AgentTool<any, CliResult>];
```
Exact classification rules (`classifyCliCommand(command)`):
- Strip leading `"mediadesk "` if present, tokenize first two words (`domain`, `sub`).
- `"read"`: `help`, `status`, `doctor`, or subcommand in `["list", "get", "show", "read", "status", "next-slot", "preview", "search", "overview", "presets", "help"]`.
- `"destructive"`: subcommand in `["delete", "remove", "reset", "revoke", "clear", "purge"]`.
- `"write"`: everything else (`create`, `set`, `add`, `update`, `save`, `activate`, `configure`, `set-target`, `export`, etc.).
- `mediadesk_cli_read`: ONLY executes commands classified as `"read"`; returns `{ ok: false, command, error: { code: "READ_ONLY_TOOL", message: "只读工具禁止写操作，请改用 mediadesk_cli_write。" } }` if a write/destructive command is passed.
- `mediadesk_cli_write`:
  - Rejects `"destructive"` commands unless `options?.allowDestructive === true` (or explicit `--confirm` flag is present in the command string after stripping it before dispatch), returning `{ ok: false, command, error: { code: "CONFIRMATION_REQUIRED", message: "高风险删除/重置操作需要用户明确确认（附加 --confirm）。" } }`.
  - Executes allowed `"write"` (and confirmed `"destructive"`) commands via `runMediaDeskCli`.

---

## 4. P2-A: Unify Legacy `chat-reply` Subagent with Harness Prompt (`apps/desktop/src/main/desktop-services.ts`)

### 4.1 `apps/desktop/src/main/unified-chat-subagent.ts` (NEW, `<= 120` LOC)
Extract and upgrade the `chat-reply` subagent out of `desktop-services.ts` (which also frees ~65 LOC in `desktop-services.ts`!):
```ts
export function registerUnifiedChatSubagent(deps: {
  runtime: MediaDeskRuntime;
  vault: LocalCredentialVault;
  storage: StorageDriver;
  llmClient: LlmClient;
}): void;
```
Exact behavior:
- Registers `"chat-reply"` on `deps.runtime.subagents`.
- Builds the system prompt using `buildHarnessSystemPrompt({ styleMarkdown, creatorProfile, workspaceSummary, userMessage: message, cliAvailable: false })` (same 8-layer CreatorProfile + Platform Rules + Anti-AI-Slop + Draft-First harness used by `PiAgentRuntime`!) instead of the outdated `buildChatMessages` legacy prompt.
- Runs `normalizeAssistantMarkdown(raw)` on the LLM response (eliminating `<think>` leaks and normalizing markdown formatting identically to `PiAgentRuntime`!).
- Preserves exact return contract `{ reply: string }` and empty-input / missing-API-key Chinese guidance messages so all existing `chat-reply` tests pass unchanged.

### 4.2 `apps/desktop/src/main/desktop-services.ts` (keep `<= 360` LOC)
- Replace the inline 60-line `runtime.subagents.register("chat-reply", ...)` block with `registerUnifiedChatSubagent({ runtime, vault, storage, llmClient });` and remove now-unused `buildChatMessages` / `buildChatPrompt` imports if no longer referenced in `desktop-services.ts`.

---

## 5. P2-B: Electron `utilityProcess` Isolated Worker Bridge (`apps/desktop/src/main/agent-worker-bridge.ts`)

### 5.1 `apps/desktop/src/main/agent-worker-bridge.ts` (NEW, `<= 180` LOC)
A clean, testable, crash-resilient isolation bridge following Electron's `utilityProcess` + `MessageChannelMain` pattern:
```ts
export interface UtilityProcessLike {
  readonly pid?: number;
  postMessage(message: unknown, transfer?: unknown[]): void;
  on(event: "message" | "exit", listener: (...args: unknown[]) => void): void;
  kill(): boolean;
}

export interface UtilityProcessSpawner {
  fork(modulePath: string, args?: string[], options?: { serviceName?: string; env?: NodeJS.ProcessEnv }): UtilityProcessLike;
}

export interface IsolatedWorkerRequest {
  id: string;
  method: string;
  payload?: unknown;
}

export interface IsolatedWorkerResponse {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: { code: string; message: string };
}

export interface AgentWorkerBridgeOptions {
  spawner?: UtilityProcessSpawner | null;
  entryPath?: string;
  requestTimeoutMs?: number; // default 30_000
  maxRestarts?: number;      // default 3
  fallbackExecutor?: (method: string, payload?: unknown) => Promise<unknown>;
}

export class AgentWorkerBridge {
  readonly mode: "utility-process" | "in-process-fallback";
  get restartCount(): number;
  get isRunning(): boolean;
  async request<T = unknown>(method: string, payload?: unknown): Promise<T>;
  dispose(): void;
}
```
Exact behavior:
1. When `spawner` and `entryPath` are provided, `mode === "utility-process"`: lazily forks child via `spawner.fork(entryPath, [], { serviceName: "mediadesk-agent-worker" })`, correlates requests by `id`, enforces `requestTimeoutMs` timeout, and listens for `"exit"`:
   - On unexpected worker crash (`exit` with non-zero code): rejects all currently in-flight promises with coded error `WORKER_CRASHED` (never hangs main process!), increments `restartCount`, clears `#child`, and transparently respawns on the next `request()` up to `maxRestarts` (returning `WORKER_RESTART_EXHAUSTED` if exceeded).
   - Main process Vault / SQLite remain completely unaffected!
2. When `spawner` is null/unavailable (Node tests, headless mode, or fallback): `mode === "in-process-fallback"`, transparently delegates `request(method, payload)` to `fallbackExecutor(method, payload)`.
3. Export `AgentWorkerBridge` from `apps/desktop/src/main/index.ts`.

---

## 6. Verification Tests (`tests/preload-cli-split-and-worker.test.ts`, `<= 420` LOC)
Create `tests/preload-cli-split-and-worker.test.ts` covering:
1. `createDomainSurface` & `createPreloadApi`:
   - Allowed domain actions (`domains.cli.invoke("exec", ...)`, `domains.studio.invoke("render-card", ...)`) dispatch exact prefixed IPC channels.
   - Cross-domain calls (`domains.cli.invoke("vault:set", ...)`, `domains.media.invoke("billing:activate", ...)`) are rejected with `UNKNOWN_CHANNEL` without touching `ipcRenderer.invoke`.
   - Top-level `creatorhub` and every domain object are frozen (`Object.isFrozen`).
2. `classifyCliCommand` & `createMediaDeskCliSplitTools`:
   - Read-only commands pass `mediadesk_cli_read`; write/delete commands are blocked with `READ_ONLY_TOOL`.
   - Normal writes (`idea add`, `profile set`) pass `mediadesk_cli_write`.
   - Destructive commands (`profile reset`) are blocked with `CONFIRMATION_REQUIRED` unless `--confirm` or `allowDestructive: true` is supplied, and execute cleanly when confirmed.
3. `registerUnifiedChatSubagent`:
   - Injects `CreatorProfile` into the prompt passed to `llmClient`, strips `<think>...</think>` via `normalizeAssistantMarkdown`, and returns clean Chinese guidance when API key is missing.
4. `AgentWorkerBridge`:
   - Utility-process mode correlates concurrent requests/responses cleanly.
   - Simulated unexpected worker crash (`exit(1)`) rejects in-flight request with `WORKER_CRASHED`, automatically respawns on next request (`restartCount === 1`), and enforces `maxRestarts` limit.
   - In-process fallback mode delegates transparently when `spawner` is omitted.
