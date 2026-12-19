# Phase 9: Report P1 — Dynamic Read-Only MCP Tools, Shared Local OpenAPI Host & Muse WebGL Resilience

> Source: `mediadesk_research_report.md` Section 4.2 P0.1 (Local OpenAPI shared ledger), P1.2 (Dynamic MCP tools), P1.3 (Muse 3D WebGL resilience)
> Methodology: PAI AI-Native Engineering Playbook (parameter-exact spec -> Claude Code -> 8-gate `verify.sh` + 10-scenario live DeepSeek Golden Eval)

## 1. Non-Negotiable Invariants
- Preserve `IPC_CHANNELS.length === 190` and `createMediaDeskTools(host).length === 12`.
- Keep EVERY `.ts`/`.tsx`/`.mjs` source file `<= 400` LOC and every test file `<= 500` LOC.
- ZERO empty `catch {}` blocks; ZERO Electron imports in `packages/core/`; ZERO unused exports (`knip` clean).
- Pull-Only hard invariant: ANY write-capable external MCP tool MUST be filtered out at discovery time AND blocked by `McpClientManager.callTool` at invocation time (defense-in-depth).
- Local OpenAPI server MUST bind strictly to `127.0.0.1` only.

---

## 2. Dynamic Read-Only MCP Tools in PiAgentRuntime

### 2.1 `packages/core/src/mcp-client/manager.ts` (keep `<= 395` LOC)
- In `testConnection(serverId)`: when `tools/list` succeeds, also cache `this.#toolCache.set(serverId, new Map(tools.map((tool) => [tool.name, tool])))` so tested servers immediately expose their discovered tools without an extra roundtrip!
- Add synchronous read method:
  ```ts
  listCachedTools(serverId?: string): Array<{ serverId: string; tool: McpToolDescriptor }>
  ```
  - If `serverId` is given, returns entries for that server only; otherwise returns all cached tools across all registered servers.

### 2.2 `packages/core/src/agent/mcp-dynamic-tools.ts` (NEW, `<= 150` LOC)
Pure Node/TypeScript adapter (zero Electron imports):
```ts
import type { AgentTool } from "@mariozechner/pi-agent-core";
import type { McpToolDescriptor } from "../mcp-client/types.ts";

export interface DynamicMcpToolSource {
  listServers(): Array<{ id: string; name: string }>;
  listCachedTools(serverId?: string): Array<{ serverId: string; tool: McpToolDescriptor }>;
  listTools?(serverId: string): Promise<McpToolDescriptor[]>;
  callTool(serverId: string, name: string, args?: Record<string, unknown>): Promise<unknown>;
}

export interface DynamicMcpToolOptions {
  maxTools?: number;        // default 24
  maxOutputChars?: number;  // default 12_000
}

export function formatDynamicMcpToolName(serverId: string, toolName: string): string;
export function filterReadOnlyMcpTools(
  entries: ReadonlyArray<{ serverId: string; tool: McpToolDescriptor }>,
): Array<{ serverId: string; tool: McpToolDescriptor }>;
export function createDynamicMcpAgentTools(
  source: DynamicMcpToolSource,
  options?: DynamicMcpToolOptions,
): AgentTool<any, { serverId: string; toolName: string; raw: unknown }>[];
export async function discoverDynamicMcpAgentTools(
  source: DynamicMcpToolSource,
  options?: DynamicMcpToolOptions,
): Promise<AgentTool<any, { serverId: string; toolName: string; raw: unknown }>[]>;
```
Exact behavior:
1. `formatDynamicMcpToolName(serverId, toolName)`: lowercases and replaces non-`[a-z0-9_]` runs with `_`, trims leading/trailing `_`, returns `mcp_${s}_${t}`.slice(0, 64).
2. `filterReadOnlyMcpTools(entries)`: keeps ONLY entries where `!isWriteCapableTool(entry.tool)` (imported from `../mcp-client/pull-only.ts`).
3. `createDynamicMcpAgentTools(source, options)`:
   - Reads `filterReadOnlyMcpTools(source.listCachedTools())`, deduplicates tool names (appending `_2`, `_3` if needed), caps at `maxTools` (default `24`).
   - Each tool uses `Type.Object({}, { additionalProperties: true })` (or permissive `Type.Record(Type.String(), Type.Unknown())`) so the LLM can pass the server's documented arguments.
   - `execute`: re-verifies `!isWriteCapableTool(tool)` (throwing if violated), calls `await source.callTool(serverId, tool.name, args ?? {})`, formats result via compact JSON truncated to `maxOutputChars` (default `12_000`).
4. `discoverDynamicMcpAgentTools(source, options)`:
   - Iterates `source.listServers()` and calls `source.listTools(s.id)` in parallel via `Promise.allSettled` (fail-soft: unreachable servers never break discovery), then returns `createDynamicMcpAgentTools(source, options)`.

### 2.3 `apps/desktop/src/main/agent-bootstrap.ts` (keep `<= 250` LOC)
- Keep `createMediaDeskTools(host)` untouched (exact 12 tools invariant!).
- In `AgentRuntimeCache.get()`:
  - Compute `mcpSignature = this.#deps.mcp ? this.#deps.mcp.listCachedTools().map((e) => `${e.serverId}:${e.tool.name}`).sort().join(",") : ""` and include `mcpSignature` in `signature` so newly connected/discovered read-only MCP servers automatically refresh the cached runtime!
  - When `!this.#deps.tools` and `this.#deps.mcp`: append `...createDynamicMcpAgentTools(this.#deps.mcp)` to `tools`.

---

## 3. Shared Persistent Local `127.0.0.1` OpenAPI Host

### 3.1 `apps/desktop/src/main/local-api-host.ts` (NEW, `<= 120` LOC)
Mounts `createLocalApiServer` directly onto real persistent `DesktopServices` (sharing the exact SQLite-backed `QuotaLedger`, `ApiKeyStore`, `MediaDeskRuntime`, and `BriefingEngine`):
```ts
import type http from "node:http";
import type { DesktopServices } from "./ipc-types.ts";

export interface StartedDesktopLocalApi {
  server: http.Server;
  host: "127.0.0.1";
  port: number;
  baseUrl: string;
  close(): Promise<void>;
}

export function createDesktopLocalApiServer(services: DesktopServices): http.Server;
export async function startDesktopLocalApi(
  services: DesktopServices,
  options?: { port?: number },
): Promise<StartedDesktopLocalApi>;
```
Exact behavior:
- `getSnapshots`: reads `await services.runtime.listSnapshots()` and maps to `AccountMetricSnapshot[]` (with numeric defaults when optional fields are absent).
- `generateBriefing`: reads `readLlmSettings(services.vault)`; if missing apiKey or model, throws `new LlmNotConfiguredError()`; otherwise generates via `services.briefingEngine.generate(snapshots, settings)` and persists via `services.runtime.saveBriefing(...)` before returning `briefing.summary`.
- `startDesktopLocalApi`: binds strictly to `"127.0.0.1"` (`port ?? 0` or requested port), awaits `"listening"` event, returns `{ server, host: "127.0.0.1", port, baseUrl, close }`.

### 3.2 `apps/desktop/src/main/headless-core.ts` (`<= 95` LOC)
- Extend `DesktopBootstrapConfig`: add optional `dataDir?: string;` and `services?: DesktopServices;`.
- When `config.services` is provided: delegate straight to `createDesktopLocalApiServer(config.services)` (bound to `127.0.0.1`).
- When `config.dataDir` is provided (without `config.services`): hydrate persistent `SqliteStorageDriver` + `createPersistentBillingStores(storage, "free", 3)` so headless mode ALSO persists `QuotaLedger` and `ApiKeyStore` (`md_live_` prefix)!
- Keep zero-arg `startHeadlessCore()` 100% backward-compatible with existing tests.

---

## 4. Muse 3D WebGL Resilience & Background `rAF` Pause

### 4.1 `apps/desktop/src/renderer-react/muse/muse-vrm.ts` (keep `<= 365` LOC)
1. **Pixel Ratio Cap**:
   - Export `export const MAX_MUSE_PIXEL_RATIO = 2;`
   - In `resize(nextWidth, nextHeight, nextPixelRatio = 1)`: clamp `pixelRatio = Math.min(MAX_MUSE_PIXEL_RATIO, Math.max(1, nextPixelRatio))`.
2. **Conditional `preserveDrawingBuffer`**:
   - Add optional 4th parameter `options?: { preserveDrawingBuffer?: boolean }` to `createMuseVrmRenderer(...)`.
   - Default `preserveDrawingBuffer` to `Boolean(options?.preserveDrawingBuffer)` (default `false` — avoids continuous GPU backbuffer copy during normal use!).
3. **Optional `VRMUtils.combineMorphs`**:
   - Add `combineMorphs?(root: THREE.Object3D): void;` to `MuseVrmUtils`.
   - Call `VRMUtils.combineMorphs?.(vrm.scene)` safely after `combineSkeletons(vrm.scene)` if present.
4. **`webglcontextlost` / `webglcontextrestored` Listeners**:
   - Track `let contextLost = false;`.
   - Register `onContextLost = (event: Event) => { event.preventDefault(); contextLost = true; status = "fallback"; }`.
   - Register `onContextRestored = () => { contextLost = false; if (stage) { applySize(); status = "ready"; } }`.
   - Attach both listeners to `canvas` when WebGL initializes; in `draw(...)`, if `contextLost` return immediately without throwing WebGL errors; remove both listeners cleanly in `dispose()`.

### 4.2 `apps/desktop/src/renderer-react/muse/MuseScene.tsx` (keep `<= 360` LOC)
- Stop scheduling `requestAnimationFrame` while `document.hidden === true`!
  - Extract `scheduleNextFrame()` helper: if `raf === 0 && !document.hidden`, set `raf = requestAnimationFrame(loop)`.
  - Inside `loop`: set `raf = 0;` at the top, run the frame update, then call `scheduleNextFrame()` at the bottom ONLY if `!document.hidden`.
  - Add `onVisibilityChange` listener on `document`:
    - When `document.hidden`: cancel `raf` (`cancelAnimationFrame(raf); raf = 0;`) — **0 background rAF ticks when window is hidden/minimized**!
    - When `!document.hidden`: reset `last = performance.now(); needsImmediateDraw = true; scheduleNextFrame();`.
  - Clean up `document.removeEventListener("visibilitychange", onVisibilityChange)` on unmount.

---

## 5. Verification Tests (`tests/mcp-dynamic-and-local-api.test.ts`, `<= 420` LOC)
Create `tests/mcp-dynamic-and-local-api.test.ts` testing:
1. **Dynamic MCP Read-Only Tools**:
   - Server exposing mixed read (`search_notes`, `get_page`, `list_docs`) and write (`delete_page`, `create_doc`, `updatePage`, `append_block`, `share_item`, plus a sneakily named `fetch_note` with description `"Update a note"`) tools:
     - `filterReadOnlyMcpTools` & `createDynamicMcpAgentTools` register ONLY the 3 read-only tools — **100% of write-capable tools are excluded**!
     - Executing a dynamic read-only tool invokes `mcp.callTool(serverId, toolName, args)` and returns truncated JSON text.
     - `McpClientManager.testConnection` populates `listCachedTools()` and `AgentRuntimeCache.get()` automatically picks up the dynamic read-only MCP tools while keeping `createMediaDeskTools(host).length === 12` untouched!
2. **Shared Persistent Local OpenAPI Host**:
   - Create `services = createDesktopServices({ dataDir: tempDir })`, issue an API key (`md_live_...`), start `startDesktopLocalApi(services, { port: 0 })`:
     - Verify `host === "127.0.0.1"`.
     - Verify unauthorized `GET /v1/accounts/metrics` returns `401`.
     - Verify authorized `GET /v1/accounts/metrics` with the desktop `md_live_` key returns `200` with snapshots from `services.runtime`.
     - Verify `startHeadlessCore({ apiPort: 0, dataDir: tempDir })` loads the SAME persisted `ApiKeyStore` and `QuotaLedger` from SQLite across restart!
3. **Muse WebGL Resilience Static & Behavioral Contract**:
   - Assert `MAX_MUSE_PIXEL_RATIO === 2`.
   - Inspect `muse-vrm.ts` and `MuseScene.tsx` contracts (or exercise `visibilitychange` / `webglcontextlost` / `webglcontextrestored` hygiene cleanly in unit test).
