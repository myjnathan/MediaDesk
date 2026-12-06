# Spec (Gate 1): 首批 4 平台真机会话采集、实时指标与草稿箱适配器

- Date: 2026-12-06
- Workstream: `slice-4-live-adapters-batch1`
- Branch (Actual): `feat/slice-4-live-adapters-batch1`
- Status: approved（Gate 1 已批准；2026-12-06 实现完成）
- Depends on: `2026-12-06-adapters-and-briefing`、`2026-12-06-electron-desktop-app`、`2026-12-06-slice-2-macos-win-shell`、`2026-12-06-slice-3-card-renderer-and-guardrail`
- Gate 0 anchors: `.ai/specs/00-prd-outline.md`（v1.0 首批真机打通 X / 抖音 / 小红书 / 微信公众号；Draft-First）、`.ai/specs/01-tech-baseline.md`（`adapters/` 注入式传输、Electron `BrowserWindow` 扫码登录、core 不得依赖 Electron）

## 1. Goal & Non-Goals

**Goal**
1. 在 `apps/desktop/src/main/session-capture.ts` 实现跨 macOS/Windows 的 Electron `BrowserWindow` 会话采集：每平台独立持久分区 `persist:mediadesk-<platform>`，人工完成扫码/OAuth/验证码后，把该会话的 Cookie/CSRF/页面令牌以只读上下文交给适配器。
2. 对 4 个 v1.0 首发平台（`x`、`douyin`、`xiaohongshu`、`wechat-mp`）提供**实时指标**适配器：基于已采集会话构造平台请求，解析为现有 `AccountMetricSnapshot`。
3. 对同 4 平台提供**推入草稿箱**适配器：只创建/更新平台草稿，绝不发布；无可用会话或平台草稿能力未验证时显式失败，不伪造成功。
4. **人工在环硬约束**：检测到二维码等待、CAPTCHA、滑块、短信或身份验证时，状态切换为 `human_action_required` / `awaiting_user`，保留并聚焦登录窗口，暂停自动请求；程序不得点击、输入、注入事件或求解验证。
5. **可脱敏 fixture 录制**：把一次受控的真实响应投影为仅含映射字段的 fixture，稳定替换账号名/ID/邮箱/手机号，绝不写入 Cookie、Token、Authorization 或原始响应。
6. 全部纯逻辑在无 Electron、无显示器、无网络的 headless `node --test` 中可验证；现有测试按分区名、通道数等契约同步更新并保持全绿。

**Non-Goals**
- 不破解、绕过或自动化任何 CAPTCHA / 人机校验 / 风控；不伪造 UA 指纹、不使用隐身/反检测 Chromium 参数、不做代理轮换。
- 不读取应用分区以外的系统浏览器 Cookie 数据库或钥匙串；不把会话 Cookie 额外复制到 vault、快照、日志或 Linux/Windows 明文文件。
- 不注册 X OAuth 应用、不接入平台官方开放平台密钥；X 使用用户在登录窗口内建立的网页会话。
- 不实现发布、定时发布、自动发布、评论/回复；`autoPublish` 恒为 `false`。
- 不新增运行时/开发依赖；不引入 DOM 解析器、Playwright 或 Puppeteer。
- 不改动 billing/quota/license 语义、MCP 传输、mobile-ios、server、dsh-plugin。
- 不实现历史快照、增量指标、图表；仍只保留每平台最新快照。
- 测试不发真实网络请求、不启动真实 Electron 二进制。

## 2. Architecture & Data Flow

```
renderer（账号页）
  └─ platforms:session-start ──► main SessionCaptureManager
                                   └─ BrowserWindow(partition=persist:mediadesk-<id>, show:true)
                                        ├─ 用户扫码/OAuth/验证（人工）
                                        ├─ 只读 pageText + URL + headers → detectChallenge
                                        ├─ 挑战 → human_action_required（窗口聚焦，自动流程暂停）
                                        └─ 会话就绪 → SessionContext（内存）
platforms:sync
  └─ main runDefaultSync
       ├─ 先检查 4 平台会话就绪（未就绪不扣额度）
       ├─ adapter.fetchMetrics(cookieHeader, { userAgent, headers }) ──► fetch
       ├─ parseLiveMetrics → AccountMetricSnapshot → SnapshotStore
       └─ 401/403 → SESSION_EXPIRED；验证页面 → HUMAN_ACTION_REQUIRED
studio:push-drafts
  └─ core guardrail（既有）──► createLiveDraftTransport(getSession)
       └─ 平台草稿端点 POST ──► { remoteDraftId, url }（mode:"drafts"）
fixture 录制（可选，环境变量开启）
  └─ sanitizeFixture(allowlist 投影 + 占位替换) → 外部目录（默认不写仓库）
```

## 3. Boundaries & Invariants

- **适配器边界**：`apps/desktop/src/adapters/**` 不得出现字符串 `billing`、不得 `import "electron"`，也不得 import `../vault/*`、`../billing/*`、`../api-server/*`、`../main/*`。Electron 只允许出现在 `apps/desktop/src/main/**`。
- **会话边界**：`SessionContext` 只存在于主进程内存；不落盘、不进 IPC 返回值、不进错误 message。IPC 只暴露状态、分区名、挑战类别与时间戳。
- **人工在环**：`SessionCaptureManager` 只允许调用 `loadURL`、`show`、`focus`、`on`、`readPageText`、`close`。禁止 `executeJavaScript` 中出现 `click`、`dispatchEvent`、`sendInputEvent`、`insertText` 或修改验证控件；读取正文的脚本必须是固定只读表达式并截断长度。
- **不猜测平台密钥**：X 的 GraphQL bearer/queryId 只能从当前会话加载的网页运行时内存提取；提取失败返回 `DRAFT_UNSUPPORTED` / `SESSION_NOT_READY`，不得硬编码猜测值。其他平台的 token 同样只来自已登录会话。
- **凭证脱敏**：错误、fixture、快照、日志只能包含平台、字段路径、HTTP 状态、挑战类别；禁止包含 Cookie/CSRF/Token/邮箱/手机号/原始响应体。
- **确定性**：注入 `now()` 与 `fetchImpl`；无隐式 `new Date()`/随机 ID；同一 fixture + `capturedAt` 输出逐字节一致。
- **可擦除语法**：无 `enum`、`namespace`、构造函数参数属性；相对导入带 `.ts`；`npm run lint` 边界检查保持通过。
- **Draft-First 不变**：`pushToDrafts` 仍无 publish 分支；新增 X 仅作为第 4 个**草稿**目标，`autoPublish: false` 不变。

## 4. File Contracts

| 文件 | 导出 / 职责 |
|---|---|
| `apps/desktop/src/adapters/session-protocol.ts`（新增） | `SESSION_PARTITION_PREFIX = "persist:mediadesk-"`、`sessionPartition()`、`SessionPhase`、`ChallengeKind`、`ChallengeSignal`、`SessionContext`、`detectChallenge()`、`isSessionCookie()`、`renderCookieHeader()`、`extractSessionTokens()`。纯函数，无 I/O。 |
| `apps/desktop/src/adapters/base-adapter.ts`（修改） | `LoginWindowMetadata.partition` 改用 `sessionPartition()`；`AdapterFetchOptions` 增加 `userAgent?`、`headers?`，调用方值优先于默认 UA。 |
| `apps/desktop/src/adapters/live-metrics.ts`（新增） | `MetricsRequest`、`buildMetricsRequest(platform, session)`、`parseLiveMetrics(platform, payload, contentType, capturedAt)`、`SessionNotReadyError`、`SessionExpiredError`、`HumanActionRequiredError`。复用 `parseMappedFixture`。 |
| `apps/desktop/src/adapters/draft-push.ts`（新增） | `LIVE_DRAFT_PLATFORMS = ["wechat-mp","xiaohongshu","douyin","x"]`、`LiveDraftPlatform`、`DraftSessionProvider`、`buildDraftRequest()`、`createLiveDraftTransport()`、`DraftUnsupportedError`。只生成草稿请求。 |
| `apps/desktop/src/adapters/fixture-recorder.ts`（新增） | `sanitizeFixture()`、`recordFixture()`、`FixtureRecorderError`。allowlist 投影 + 稳定占位替换 + 原子写入。 |
| `apps/desktop/src/main/session-capture.ts`（新增） | `SessionWindow`、`SessionProvider`、`SessionCaptureManager`、`createElectronSessionCapture(electron)`、`SessionStatusView`。控制器不静态 import Electron。 |
| `apps/desktop/src/main/index.ts`（修改） | `runDefaultSync` 优先读取会话，失败回退 vault；同步前检查会话就绪；注入 live draft transport；新增 session IPC 处理器；错误映射。 |
| `apps/desktop/src/shared/ipc-contract.ts`（修改） | 新增 3 个 channel、请求/响应类型、错误码；`IPC_CHANNELS` 由 23 → 26。 |
| `apps/desktop/src/renderer/{index.html,styles.css,app.mjs}`（修改） | 账号页会话状态、打开登录窗口按钮、`human_action_required` 警示条；只消费 design tokens。 |
| `packages/core/src/studio/draft-first.ts`（修改） | `DRAFT_TARGETS` 增加 `"x"`（仍为草稿目标，无发布）。 |
| `tests/session-protocol.test.ts`（新增） | 分区名、Cookie 允许清单、令牌提取、4 平台挑战识别表。 |
| `tests/session-capture.test.ts`（新增） | 假窗口/假会话状态机、人工验证暂停、无点击/输入、同步映射。 |
| `tests/live-adapters.test.ts`（新增） | 4 平台指标请求/解析/过期/挑战；4 平台草稿请求；X 能力缺失显式失败。 |
| `tests/fixture-recorder.test.ts`（新增） | 脱敏、默认关闭、原子写、失败不回显原文。 |
| `tests/adapters.test.ts`、`tests/electron-ipc.test.ts`、`tests/renderer-shell.test.ts`、`tests/studio-core.test.ts`（修改） | 分区名改为 `persist:mediadesk-<id>`；通道/错误码数量；会话 UI 静态断言；4 个草稿目标。 |
| `tests/fixtures/adapters/live/{x,douyin,xiaohongshu,wechat-mp}.json`（新增） | 人工复核后的脱敏响应 fixture。 |

### 4.1 会话协议

```ts
export const SESSION_PARTITION_PREFIX = "persist:mediadesk-";
export type SessionPhase =
  | "idle" | "opening" | "awaiting_user" | "human_action_required"
  | "authenticated" | "expired" | "closed" | "error";
export type ChallengeKind = "qr_scan" | "captcha" | "slide" | "sms" | "identity" | "unknown";
export interface ChallengeSignal {
  kind: ChallengeKind;
  reason: "login_required" | "human_verification";
  evidence: string; // 固定代码，如 "captcha_keyword"，不含页面原文
}
export interface SessionContext {
  platform: PlatformId;
  partition: string;
  cookieHeader: string;
  userAgent: string;
  csrfToken?: string;
  urlToken?: string;
  capturedAt: string;
}
export function detectChallenge(input: {
  platform: PlatformId; url: string; title: string; bodyText: string;
}): ChallengeSignal | null;
```

- `sessionPartition(id)` 必须返回 `persist:mediadesk-<id>`；旧 `persist:creatorhub-*` 不迁移（用户重新登录一次）。
- Cookie 只接受 `cookieDomains` 允许清单内的域；`renderCookieHeader` 按名称排序输出，保证确定性。
- 挑战识别（按平台关键字表）：二维码/扫码页 → `{kind:"qr_scan", reason:"login_required"}`；CAPTCHA/滑块/短信/身份验证 → `{kind, reason:"human_verification"}`。匹配到多个时优先级 `captcha > slide > sms > identity > qr_scan`。
- `extractSessionTokens`：X 读取 `ct0`（CSRF）；微信从 URL 查询参数读取 `token`；抖音/小红书仅 Cookie。缺失不报错，由实时适配器在需要时抛 `SessionNotReadyError`。

### 4.2 会话采集状态机

```ts
export interface SessionWindow {
  loadURL(url: string): Promise<void>;
  show(): void;
  focus(): void;
  close(): void;
  isDestroyed(): boolean;
  currentUrl(): string;
  pageTitle(): string;
  readPageText(): Promise<string>; // 只读，截断 4000 字符
  on(event: "did-navigate" | "did-finish-load" | "closed", listener: () => void): void;
}
export interface SessionProvider {
  getCookies(partition: string, domains: readonly string[]): Promise<Array<{ name: string; value: string; domain: string }>>;
  getUserAgent(partition: string): Promise<string>;
}
export class SessionCaptureManager {
  start(platform: PlatformId): Promise<SessionStatusView>;
  status(platform: PlatformId): SessionStatusView;
  close(platform: PlatformId): Promise<void>;
  getContext(platform: PlatformId): Promise<SessionContext>;
  on(event: "status", listener: (view: SessionStatusView) => void): () => void;
}
```

- `start`：幂等；创建窗口（`partition`、`nodeIntegration:false`、`contextIsolation:true`、`sandbox:true`），`show:true` + `focus()`，加载 `loginUrl`，状态 `awaiting_user`。
- 导航/加载后：先检测挑战；`human_verification` → `human_action_required`，窗口保持显示并聚焦，不发起任何自动请求；`qr_scan` → `awaiting_user`。无挑战且允许域 Cookie 非空 → `authenticated`。
- 重复检测到 `human_verification` 时不重试、不点击；只更新状态与时间戳。
- `getContext`：`human_action_required` 抛 `HumanActionRequiredError`；`!authenticated` 抛 `SessionNotReadyError`；否则组装 `SessionContext`（内存）。
- `close`：销毁窗口，状态 `closed`；再次 `start` 可重新打开。
- Electron 绑定：`createElectronSessionCapture(electron)` 使用 `session.fromPartition(partition)` 取 Cookie/UA，返回 `SessionCaptureManager`；未传入 Electron 时返回 `null`（headless/测试）。

### 4.3 实时指标

```ts
export interface MetricsRequest { url: string; init: RequestInit; }
export function buildMetricsRequest(platform: PlatformId, session: SessionContext): MetricsRequest;
export function parseLiveMetrics(
  platform: PlatformId, payload: string, contentType: string, capturedAt: string,
): AccountMetricSnapshot;
```

- 请求头固定包含 `Cookie: <session.cookieHeader>`、`User-Agent: <session.userAgent>`；X 额外 `X-CSRF-Token` 与来自会话的 `Authorization: Bearer`；微信 URL 注入 `session.urlToken`。
- 4 平台端点集中在 `LIVE_ENDPOINTS` 常量；响应只接受 JSON，微信若返回 HTML 则走窄正则提取（`id="..."` 白名单），不引入 DOM。
- `401/403` → `SessionExpiredError`；响应 URL/正文命中挑战 → `HumanActionRequiredError`；字段缺失/坏 JSON → `AdapterParseError`。
- 会话 Cookie/UA 不得写死为常量；`fetchMetrics` 扩展 `AdapterFetchOptions` 支持 `userAgent?` 与 `headers?`。

### 4.4 草稿箱

```ts
export const LIVE_DRAFT_PLATFORMS = ["wechat-mp", "xiaohongshu", "douyin", "x"] as const;
export function buildDraftRequest(
  platform: LiveDraftPlatform, session: SessionContext, input: DraftPushInput,
): { url: string; init: RequestInit };
export function createLiveDraftTransport(options: {
  getSession: (platform: LiveDraftPlatform) => Promise<SessionContext>;
  fetchImpl?: typeof fetch;
}): DraftPushTransport;
```

- 返回 `{ remoteDraftId, url? }`；不调用任何 publish/审核/定时接口。
- 平台草稿端点常量集中管理；能力未验证或令牌缺失时抛 `DraftUnsupportedError`（不猜测端点）。
- `studio:push-drafts` 既有 guardrail 预检与 `DRAFT_NOT_FOUND` 语义不变；新增 `DRAFT_UNSUPPORTED` 映射。
- `packages/core/src/studio/draft-first.ts` 的 `DRAFT_TARGETS` 追加 `"x"`；`isDraftTarget` 随之为 4 个，`autoPublish` 仍为 `false`。

### 4.5 Fixture 脱敏录制

```ts
export function sanitizeFixture(
  platform: PlatformId, raw: string, mapping?: FixtureMapping,
): { json: string; replacements: number };
export async function recordFixture(options: {
  platform: PlatformId; raw: string; capturedAt: string;
  outputDir: string; enabled: boolean; now?: () => Date;
}): Promise<string | null>;
```

- 只保留 `FixtureMapping` 指向的路径；未知键全部丢弃。
- 账号名 → `<account>`；数字 ID/邮箱/手机号 → `<redacted:1>`…（按出现顺序稳定编号）；`cookie`/`authorization`/`token`/`csrf`/`session` 键直接删除。
- 默认 `enabled:false`（`MEDIADESK_RECORD_FIXTURES=1` 才开启），返回 `null` 且不写文件。
- 写入 `outputDir` 下 `mediadesk-<platform>-<timestamp>.json`，同目录临时文件 + rename，权限 `0o600`。
- 解析失败抛 `FixtureRecorderError`，message 只含平台与原因，不含 raw。

## 5. IPC Contract（23 → 26）

新增：

| Channel | 请求 | 响应 |
|---|---|---|
| `platforms:session-start` | `{ platform: PlatformId }` | `SessionStatusView` |
| `platforms:session-status` | `{ platform: PlatformId }` | `SessionStatusView` |
| `platforms:session-close` | `{ platform: PlatformId }` | `{ platform, state: "closed" }` |

```ts
export interface SessionStatusView {
  platform: PlatformId;
  partition: string;          // persist:mediadesk-<id>
  state: SessionPhase;
  challenge: { kind: ChallengeKind; reason: ChallengeSignal["reason"] } | null;
  updatedAt: string;
}
```

新增错误码：`SESSION_NOT_READY`、`SESSION_EXPIRED`、`HUMAN_ACTION_REQUIRED`、`DRAFT_UNSUPPORTED`。全部加入 `IPC_ERROR_CODES` 与 `fail()` 映射。

`platforms:sync` 语义调整：先对所有请求平台调用 `getContext` 就绪检查；任一未就绪直接返回对应错误且**不 reserve/扣额度**；通过后再 `ledger.reserve`，失败回滚逻辑不变。

## 6. Acceptance Cases（均须实际执行）

1. **分区与适配器安全矩阵**：`node --test tests/adapters.test.ts` 断言 8 平台登录元数据 `partition === "persist:mediadesk-<id>"`、登录 URL 为 `https://`、Cookie 域以 `.` 开头、三项安全开关为安全值；`git grep -n "billing\|electron" apps/desktop/src/adapters` 无命中。
2. **挑战识别与人工在环**：`node --test tests/session-protocol.test.ts tests/session-capture.test.ts`：4 平台 CAPTCHA/滑块/短信样例返回 `human_verification` 且 `evidence` 为固定代码（不含页面原文）；二维码样例返回 `qr_scan/login_required`。假窗口收到挑战后状态为 `human_action_required`，断言 `show()`/`focus()` 被调用，且不存在 click/input/dispatch 调用；`getContext` 抛 `HumanActionRequiredError`。
3. **实时指标**：`node --test tests/live-adapters.test.ts`：4 平台用注入会话 + 假 fetch 断言请求使用会话 Cookie/UA（X 带 CSRF），解析 `tests/fixtures/adapters/live/*.json` 得到预期快照；401/403 抛 `SessionExpiredError`；挑战页抛 `HumanActionRequiredError`；错误文本不含 Cookie/Token/fixture 原文。
4. **草稿箱（4 平台）**：同一测试断言 4 平台 `createLiveDraftTransport` 构造草稿请求并返回 `remoteDraftId`；请求体含标题与 Markdown；不存在 publish/autoPublish 字段；`studio:push-drafts` 在 guardrail 阻断时不调用 transport；X 缺失 bearer/queryId 时返回 `DraftUnsupportedError` 而非猜测请求。
5. **Fixture 脱敏**：`node --test tests/fixture-recorder.test.ts`：含 Cookie/邮箱/手机号/额外键的原始响应经 `sanitizeFixture` 后只保留映射字段，敏感子串全部消失，占位符稳定可复现；`enabled:false` 返回 `null` 且目录为空；坏 JSON 抛错且 message 不含 raw。
6. **IPC / 渲染器 / 回归**：`node --test tests/electron-ipc.test.ts tests/renderer-shell.test.ts`：`IPC_CHANNELS` 数量为 26 且新 channel 拒绝非法 payload；`platforms:sync` 在会话未就绪时返回 `SESSION_NOT_READY` 且额度不变；账号页含会话状态与 `human_action_required` 警示条，且无裸色值。
7. **门禁**：`./scripts/verify.sh` 退出码 0（lint 边界、typecheck 可用时、全量测试、构建、密钥扫描），并记录测试总数与前后的差异。

## 7. Decisions / Risks

- **分区命名迁移**：按任务要求统一为 `persist:mediadesk-<platform>`；旧 `persist:creatorhub-<platform>` 不做自动迁移，用户重新登录一次。旧目录清理不在本切片。
- **平台端点不稳定**：创作者后台接口与 X GraphQL 均为内部接口。本切片以集中常量 + 脱敏 fixture 锁定请求/解析契约；平台契约变化时显式 `SESSION_EXPIRED` / `AdapterParseError` / `DRAFT_UNSUPPORTED`，不静默返回旧值。
- **X 能力边界**：X 网页草稿依赖运行时 bearer/queryId；取不到时明确不支持，不硬编码猜测。X 指标同样使用网页会话，不使用官方 API Key。
- **微信 HTML 解析**：仅窄正则白名单；布局变化时解析失败，避免产生错误快照。
- **Cookie 不落盘**：会话 Cookie 只保留在 Electron 分区；`platforms:sync` 调用时读取。vault 回退仅保留给 headless/旧测试路径，不新增写入。
- **额度语义**：同步前做会话就绪检查，避免“未登录也扣额度”；通过后仍按平台数计费，回滚语义不变。
- **不做风控对抗**：检测到任何验证即暂停并交给用户；自动化只读写状态，不操作验证 UI。这既是合规约束，也是稳定性取舍。
