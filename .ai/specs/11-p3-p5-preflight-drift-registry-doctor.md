# Phase 11 (Report Roadmap P3–P5): Session Preflight, Adapter DOM Drift Monitor, IPC Domain Registry & `mediadesk doctor`

> Source: `mediadesk_research_report.md` Section 4.1–4.2 (P0.3 Preflight, P1.3 Muse capture hygiene, P2.1 IPC Self-Registration & Schema Middleware, P2.2 Drift Monitor, P2.3 Built-in Diagnostics) + `videohot_and_solo_sop_research_report.md` P0 FTS5 CJK query fix
> Methodology: PAI AI-Native Engineering Playbook (parameter-exact spec -> Claude Code -> 8-gate `verify.sh`)

## 1. Non-Negotiable Invariants
- Preserve `IPC_CHANNELS.length === 190`, `IPC_ERROR_CODES` consistency, and `createMediaDeskTools(host).length === 12`.
- Keep EVERY `.ts`/`.tsx`/`.mjs` source file `<= 400` LOC and every test file `<= 500` LOC.
- ZERO empty `catch {}` blocks; ZERO Electron imports in `packages/core/`; ZERO unused exports (`knip` clean).
- Draft-First & Pull-Only invariants preserved 100%.

---

## 2. P3-A: Platform Session Preflight Probe (`apps/desktop/src/adapters/session-preflight.ts`)

### 2.1 `apps/desktop/src/adapters/session-preflight.ts` (NEW, `<= 130` LOC)
Lightweight pre-push / pre-sync Session freshness & integrity check:
```ts
import type { PlatformId } from "./platforms.ts";
import type { SessionContext } from "./session-protocol.ts";

export const DEFAULT_SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export type SessionPreflightStatus =
  | "ready"
  | "missing"
  | "stale"
  | "empty_cookie"
  | "copy_only";

export interface SessionPreflightReport {
  platform: PlatformId;
  ok: boolean;
  status: SessionPreflightStatus;
  ageMs: number | null;
  cookieCount: number;
  message: string;
}

export interface SessionPreflightOptions {
  now?: () => Date;
  maxAgeMs?: number; // default DEFAULT_SESSION_MAX_AGE_MS
}

export function runSessionPreflight(
  platform: PlatformId,
  context: SessionContext | null | undefined,
  options?: SessionPreflightOptions,
): SessionPreflightReport;

export function runBatchSessionPreflight(
  platforms: readonly PlatformId[],
  resolveContext: (platform: PlatformId) => SessionContext | null | undefined,
  options?: SessionPreflightOptions,
): SessionPreflightReport[];
```
Exact rules:
1. If `platform === "x"`: return `{ platform, ok: true, status: "copy_only", ageMs: null, cookieCount: 0, message: "X 平台仅需本地复制发文，无需草稿箱登录态。" }`.
2. If `!context`: return `{ platform, ok: false, status: "missing", ageMs: null, cookieCount: 0, message: "未检测到已保存的平台登录会话。" }`.
3. Parse `cookieCount`: count non-empty `name=value` segments split by `;` in `context.cookieHeader`. If `cookieCount === 0`: return `status: "empty_cookie", ok: false`.
4. Compute `ageMs`: `Date.parse(context.capturedAt)` vs `now().getTime()`. If finite and `ageMs > maxAgeMs`: return `status: "stale", ok: false, ageMs, cookieCount, message: "登录会话已超过有效期，建议重新扫码登录。"`.
5. Otherwise return `{ platform, ok: true, status: "ready", ageMs, cookieCount, message: "会话状态正常。" }`.

### 2.2 Integration in `apps/desktop/src/main/studio-handlers-push.ts`
- Before invoking remote `pushDraftToDrafts` inside `pushDrafts` (when `context.sessions` is available and `payload.platform !== "x"`):
  - Check `const sessionCtx = await context.sessions.getContext(payload.platform)` (fail-soft if missing method) and run `runSessionPreflight(payload.platform, sessionCtx, { now: context.now })`.
  - If `report.status === "stale" || report.status === "empty_cookie"`: return `fail("SESSION_EXPIRED")` early before making a wasted upstream push! (Keep `status === "missing"` falling through to existing `pushDraftToDrafts` behavior so mock-transport unit tests without `sessions` remain 100% compatible!)

---

## 3. P3-B: Adapter Online DOM Drift & Null-Field-Rate Monitor (`apps/desktop/src/adapters/drift-monitor.ts`)

### 3.1 `apps/desktop/src/adapters/drift-monitor.ts` (NEW, `<= 145` LOC)
Tracks per-platform parse errors and null/empty metric rates so silent DOM/API schema drift triggers structured alerts:
```ts
import type { AccountMetricSnapshot, PlatformId } from "./platforms.ts";

export const DEFAULT_DRIFT_NULL_RATE_THRESHOLD = 0.5;
export const DEFAULT_DRIFT_PARSE_ERROR_THRESHOLD = 2;

export interface PlatformDriftSummary {
  platform: PlatformId;
  samples: number;
  parseErrors: number;
  nullAccountNameRate: number;
  zeroMetricRate: number;
  drifted: boolean;
  reasons: string[];
  lastSampleAt: string | null;
}

export interface DriftMonitorOptions {
  maxSamplesPerPlatform?: number; // default 20
  nullRateThreshold?: number;     // default 0.5
  parseErrorThreshold?: number;   // default 2
  now?: () => Date;
}

export class AdapterDriftMonitor {
  recordSnapshot(snapshot: AccountMetricSnapshot): void;
  recordParseError(platform: PlatformId, errorMessage?: string): void;
  summarize(platform: PlatformId): PlatformDriftSummary;
  summarizeAll(): PlatformDriftSummary[];
  hasDrift(): boolean;
  reset(platform?: PlatformId): void;
}
```
Exact drift rules:
- Maintains a bounded ring buffer (`maxSamplesPerPlatform`, default 20) per platform.
- `nullAccountNameRate`: fraction of recorded snapshots where `!snapshot.accountName || snapshot.accountName.trim().length === 0`.
- `zeroMetricRate`: fraction of recorded snapshots where `snapshot.followers === 0 && snapshot.viewsLast7d === 0`.
- `drifted = parseErrors >= parseErrorThreshold || (samples >= 2 && (nullAccountNameRate >= nullRateThreshold || zeroMetricRate >= 1.0))` with clear Chinese/structured `reasons`.
- Wire `AdapterDriftMonitor` cleanly into `apps/desktop/src/main/sync-service.ts` via an optional `driftMonitor?: AdapterDriftMonitor` parameter or exported default singleton `getDefaultDriftMonitor()` (recording successful snapshots and `AdapterParseError` failures cleanly without altering existing sync return values!).

---

## 4. P4: IPC Domain Self-Registration Registry & Payload Schema Middleware

### 4.1 `apps/desktop/src/main/ipc-registry.ts` (NEW, `<= 135` LOC)
Declarative domain registration + payload validation middleware:
```ts
import type { IpcChannel, IpcResult } from "../shared/ipc-contract.ts";
import type { IpcHandler, IpcHandlers } from "./ipc-types.ts";

export type PayloadValidator = (payload: unknown) => boolean;

export interface IpcDomainModule {
  readonly domain: string;
  readonly handlers: Partial<IpcHandlers>;
  readonly validators?: Partial<Record<IpcChannel, PayloadValidator>>;
}

export function requireObjectPayload(payload: unknown): boolean;
export function requireStringField(field: string): PayloadValidator;
export function withPayloadSchema(
  handler: IpcHandler,
  validate: PayloadValidator,
): IpcHandler;

export class IpcHandlerRegistry {
  registerDomain(module: IpcDomainModule): this;
  registerChannel(channel: IpcChannel, handler: IpcHandler, validate?: PayloadValidator): this;
  listRegisteredDomains(): string[];
  listRegisteredChannels(): IpcChannel[];
  build(): IpcHandlers;
}
```
Exact behavior:
- `withPayloadSchema(handler, validate)`: returns a wrapper that returns `fail("INVALID_PAYLOAD")` whenever `!validate(payload)`, else invokes `handler(payload)`.
- `IpcHandlerRegistry.registerDomain(module)`: registers every defined channel in `module.handlers`, wrapping with `module.validators?.[channel]` when provided.
- `IpcHandlerRegistry.build()`: returns the same Proxy-backed `IpcHandlers` map returning `fail("UNKNOWN_CHANNEL")` for unknown channels (100% drop-in compatible with `createIpcHandlers`).

### 4.2 Refactor `apps/desktop/src/main/ipc-handlers.ts` (keep `<= 195` LOC)
- Use `new IpcHandlerRegistry()` inside `createIpcHandlers(deps)` to register each domain module cleanly (`platforms`, `schedule`, `schedule-bulk`, `llm`, `billing`, `workspace`, `article-import`, `mcp`, `review`, `ideas`, `media`, `goals`, `analytics`, `templates`, `calendar`, `companion`, `content-mix`, `library`, `agent`, `cli`, `muse`, `tailremote`, `viral-topics`, `studio`, `links`, `automation`) and return `registry.build()`.
- Preserve 100% of all 190 `IPC_CHANNELS` and existing handler behaviors.

---

## 5. P5: `mediadesk doctor` Built-in Diagnostics + FTS5 CJK Query Enhancement

### 5.1 `packages/core/src/storage/sqlite-search.ts` & `sqlite-storage-driver.ts`
- In `packages/core/src/storage/sqlite-search.ts`, export:
  ```ts
  export function buildFts5Query(raw: string): { exactPhrase: string | null; orTokens: string | null };
  ```
  - Extracts sanitized quoted exact phrase when length >= 3.
  - Extracts distinct tokens (CJK runs >= 3 chars OR Latin/digit words >= 3 chars) joined with ` OR ` (`"tok1" OR "tok2"`), stripping FTS5 operators/quotes safely.
- In `packages/core/src/storage/sqlite-storage-driver.ts` `search(query, options)`:
  - When `text.length >= MIN_TRIGRAM_LENGTH`:
    1. Try `exactPhrase` first; if rows found, return them.
    2. If 0 hits and `orTokens` differs from `exactPhrase`, try `orTokens` (solves CJK multi-word 0-hit bug!).
    3. If still 0 hits, fall back to `LIKE` on the first non-empty token (handles 2-char Chinese words inside a longer query!).
  - Keep `sqlite-storage-driver.ts` `<= 380` LOC!

### 5.2 `packages/core/src/cli/commands-doctor.ts` (NEW, `<= 145` LOC)
Low-friction 6-point creator cold-start diagnostics (`mediadesk doctor`):
```ts
export type DoctorCheckStatus = "ok" | "warn" | "fail";

export interface DoctorCheckItem {
  id: string;
  label: string;
  status: DoctorCheckStatus;
  detail: string;
  fixHint?: string;
}

export interface DoctorReport {
  overall: DoctorCheckStatus;
  readyCount: number;
  totalCount: number;
  checks: DoctorCheckItem[];
}

export async function runDoctorCommand(host: CliHost): Promise<CliResult<DoctorReport>>;
```
Checks performed (all pure, fail-soft, zero Electron imports):
1. `storage`: verifies `host.storage` read/exists works.
2. `ai-provider`: checks `listLlmProviders(host.vault)` + active provider secret present (`warn` with fixHint `"在「账号 → AI 与密钥」添加 DeepSeek / OpenAI 等模型密钥"` if missing).
3. `image-provider`: checks `inferImageProtocol(...)` across saved providers (`ok` if AI image provider configured; `ok` or `warn` noting local card/cover fallback is ready + optional SiliconFlow/OpenAI/Gemini upgrade hint).
4. `creator-profile`: reads `readCreatorProfile(host.storage)` and checks `isCreatorProfileConfigured(profile)` (`ok` if configured; `warn` with `"运行 mediadesk profile set 或在「账号 → 写作风格」配置创作者档案"`).
5. `style-guide`: checks `STYLE.md` presence/length.
6. `mcp-pull-only`: checks `host.mcp?.listServers()` count & confirms Pull-Only policy is active.

### 5.3 Wire `doctor` into `packages/core/src/cli/dispatcher.ts`
- Add `"  mediadesk doctor                                        一键诊断环境、模型与档案健康度"` to `MEDIADESK_CLI_HELP`.
- Add `case "doctor": return await runDoctorCommand(host);`.

---

## 6. Verification Tests (`tests/preflight-drift-registry-doctor.test.ts`, `<= 450` LOC)
Create `tests/preflight-drift-registry-doctor.test.ts` testing:
1. `runSessionPreflight` & `runBatchSessionPreflight`: `x` returns `copy_only`, missing returns `missing`, empty cookie returns `empty_cookie`, expired `capturedAt` returns `stale`, fresh cookie returns `ready`.
2. `AdapterDriftMonitor`: healthy snapshots stay `drifted: false`; repeated parse errors (`>= 2`) or high null `accountName` rate (`>= 0.5`) or 100% zero metrics trip `drifted: true` with clear reasons; `reset()` clears cleanly.
3. `IpcHandlerRegistry` & `withPayloadSchema`: domain registration, schema failure returns `INVALID_PAYLOAD` before hitting handler, unknown channel returns `UNKNOWN_CHANNEL`, `listRegisteredDomains()` / `listRegisteredChannels()` accurate.
4. `buildFts5Query` + `SqliteStorageDriver.search()`: multi-word CJK natural-language query (`"一人公司 商业闭环"`) matches a draft containing both terms non-contiguously (previously returned 0 hits!), plus 2-char Chinese fallback works cleanly.
5. `runMediaDeskCli("doctor", host)`: returns structured 6-check `DoctorReport` showing `warn` on empty workspace and upgrading to `ok` after configuring AI provider + `profile set` + `style set`.
