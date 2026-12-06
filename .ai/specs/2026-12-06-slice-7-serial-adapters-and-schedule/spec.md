# Spec (Gate 1): 串行防风控适配器 + 排期调度引擎

- Date: 2026-12-06
- Workstream: `slice-7-serial-adapters-and-schedule`
- Branch: `feat/slice-7-serial-adapters-and-schedule`
- Status: approved（Gate 1；实现授权来自本次任务指令）
- Depends on: slice-1 ~ slice-6（`2026-12-06-slice-6-mcp-and-studio-export` 已通过）
- Gate 0 anchors: `.ai/specs/00-prd-full.md` §3.3、§3.4、§4、§6（Decision 1=A / 2=A / 4=A）；`.ai/specs/01-tech-baseline.md`；`.ai/specs/02-macos-ui-v7-reference.md`
- PRD modules: 模块三（4 平台真机同步与 Draft-First 入箱，P0）+ 模块四（排期工作台与调度引擎，P1）

## 1. Goal & Non-Goals

**Goal**
1. **串行防风控队列**：批量「同步全部」与「多平台推草稿」共用串行队列；平台之间插入可配置抖动延迟（默认 `800–1500ms`，测试注入 `sleep`/`random`），单平台失败**不阻塞**其余平台，结果按平台逐条返回成功 / 会话过期 / 需人工验证 / 失败。
2. **会话素材上传前置步骤**：推草稿前对 **微信公众号 / 小红书** 的 Markdown 内联图片调用已登录会话的素材上传接口，成功则替换 `<img src>`；会话缺失 / 素材缺失 / 上传失败时**保留原图并产生 WARN**，绝不阻断整批推送，也绝不记录 Cookie/Token。
3. **X 合规复制体验（Decision 1=A）**：不猜 Web GraphQL `queryId`、不自动发帖；提供「复制合规推文 + 打开 X 发帖页」：清洗外链、按 280 字符截断、写入系统剪贴板并打开 `https://x.com/intent/tweet?text=...`。
4. **排期引擎**：`packages/core/src/schedule/` 新增 `ScheduleStore`（基于 `StorageDriver`）与 60 秒扫描调度器；5 状态 `draft / scheduled / ready_in_draftbox / completed / attention_needed`；睡眠唤醒 24 小时内补偿汇总；**只通知、不自动发布**（Decision 4=A）。
5. **真实排期 UI**：`#panel-schedule` 提供周视图 / 列表视图切换、创建（含「保存为草稿」）、改期、完成、状态徽章与唤醒补偿 `role="alert"` 汇总；零假数据、无 `innerHTML`、颜色仅用设计 token。
6. 所有新逻辑可在 headless `node --test` 中验证；保留现有 240+ 测试与 v7 Liquid Glass 设计基线。

**Non-Goals**
- 不实现月视图（本切片只交周视图 + 列表视图）；不实现重复日程 / RRULE / 时区库。
- 不自动发布、不自动点击平台发布按钮、不模拟滑块/CAPTCHA、不猜 X GraphQL 或加密头。
- 不实现图床（S3/OSS/R2）；只走已登录会话的平台素材接口。
- 不实现 iPhone 推送通道本身；只留 `onCompanionNotify` 回调（默认 no-op）。
- 不修改 `billing` / `quota-ledger` 语义、`vault` 存储格式、MCP 配置中心；`adapters/*` 永不引入 `billing`；`packages/core` 永不引入 `electron`。
- 不新增 npm 依赖；不引入真实网络请求到测试；不读取真实 Cookie/Token。
- 不做安装包签名 / 图标 / CI 流水线改造；仅按 PRD Decision 5 将版本推进到 `0.1.101`。

## 2. 现状与改动边界

已存在：
- `apps/desktop/src/adapters/draft-push.ts`：单平台 `createLiveDraftTransport`，X 需经会话元数据（`csrfToken`/`bearerToken`/`draftEndpoint`），未知能力返回 `DraftUnsupportedError`。
- `apps/desktop/src/adapters/session-protocol.ts`：`SessionContext`、`SessionNotReadyError`/`SessionExpiredError`/`HumanActionRequiredError`。
- `apps/desktop/src/main/index.ts`：`runDefaultSync` 串行但**首错即抛**、无抖动；`platforms:sync` 整批 reserve/rollback；`studio:push-drafts` 单平台。
- `packages/core/src/studio/`：Markdown 子集、`scanMarkdownImages`、Guardrail、Draft-First、卡片/ZIP 导出。
- `packages/core/src/storage/storage-driver.ts`：`StorageDriver` / `MemoryStorageDriver` / `FileStorageDriver`。
- `apps/desktop/src/renderer/`：`#panel-schedule` 仅显示占位计数（`#schedule-empty`/`#schedule-draft-count`/`#schedule-subagent-count`）。
- IPC：35 channels / 31 错误码；`tests/electron-ipc.test.ts` 与 `tests/renderer-shell.test.ts` 对计数/DOM 做静态断言。

本切片只做增量扩展：既有单平台 channel 语义不变，新增批量 channel 与排期 channel。

## 3. 模块三契约：串行队列、素材前置、X 复制

### 3.1 串行队列（`packages/core/src/sync/serial-queue.ts`）

```ts
export interface SerialQueueResult<R> {
  ok: boolean;
  value?: R;
  error?: unknown;
}
export interface SerialQueueOptions {
  minDelayMs?: number;   // 默认 800
  maxDelayMs?: number;   // 默认 1500
  random?: () => number; // 默认 Math.random
  sleep?: (ms: number) => Promise<void>;
  onResult?: (result: SerialQueueResult<unknown>, index: number) => void;
}
export interface SerialQueueRun<T, R> {
  results: Array<{ item: T; result: SerialQueueResult<R> }>;
  succeeded: number;
  failed: number;
  delaysMs: number[];
}
export class SerialQueueError extends Error { readonly code: string; }
export async function runSerial<T, R>(
  items: readonly T[],
  worker: (item: T, index: number) => Promise<R>,
  options?: SerialQueueOptions,
): Promise<SerialQueueRun<T, R>>;
```

语义：
- 严格串行：`await worker(item)` 完成后才进入下一项，任意时刻最多 1 个在途。
- 抖动只发生在**相邻两项之间**：第 1 项前不等，最后一项后不等；`delay = min + floor(random() * (max - min + 1))`，再 clamp 到 `[min, max]`。
- `minDelayMs === 0 && maxDelayMs === 0` 时完全不调用 `sleep`；`min < 0`、`max < min` 或非整数抛 `SerialQueueError("invalid_delay")`。
- 单 worker 抛错被捕获为 `{ok:false,error}`，继续执行后续项；函数本身不因 worker 失败而 reject。
- `delaysMs` 记录实际等待毫秒数（测试断言用）；`onResult` 每项完成后调用一次。

### 3.2 Markdown 素材重写（`packages/core/src/studio/media-rewrite.ts`）

```ts
export type MediaPlatform = "wechat-mp" | "xiaohongshu";
export type MediaWarningCode =
  | "MEDIA_SESSION_UNAVAILABLE"
  | "MEDIA_ASSET_MISSING"
  | "MEDIA_UPLOAD_FAILED";
export interface MediaWarning { code: MediaWarningCode; message: string; src: string; }
export interface MediaUploader {
  upload(input: { platform: MediaPlatform; src: string; alt: string }): Promise<{ url: string }>;
}
export interface MediaRewriteResult {
  markdown: string;
  rewritten: number;
  warnings: MediaWarning[];
}
export async function rewriteMarkdownMedia(options: {
  markdown: string;
  platform: MediaPlatform;
  uploader?: MediaUploader;
}): Promise<MediaRewriteResult>;
```

语义：
- 识别 `![alt](src "title")` 形式的内联图片；替换时保留 `alt` 与可选 `title`，只替换 `src`。
- `uploader` 缺失或 `upload()` 抛 `MediaUploadUnavailableError` → 原样保留，追加 `MEDIA_SESSION_UNAVAILABLE` WARN；抛 `MediaUploadAssetError` → `MEDIA_ASSET_MISSING` WARN；其他错误 → `MEDIA_UPLOAD_FAILED` WARN。**永不抛出**上传失败。
- 上传成功返回 `https://` URL → 替换并 `rewritten++`；返回非 https 或空串视为 `MEDIA_UPLOAD_FAILED`。
- 同一图片出现多次时逐处替换；WARN 按出现次数记录。
- 该函数只做编排，不发起网络；平台会话与字节读取由注入的 `MediaUploader` 负责。

### 3.3 会话素材上传适配器（`apps/desktop/src/adapters/media-upload.ts`）

```ts
export const MEDIA_UPLOAD_ENDPOINTS: Readonly<Record<MediaPlatform, string>>;
export class MediaUploadUnavailableError extends Error {
  readonly platform: MediaPlatform;
  readonly reason: "session_unavailable" | "session_expired" | "human_action_required";
}
export class MediaUploadAssetError extends Error { readonly platform: MediaPlatform; }

export interface MediaAsset {
  bytes: Uint8Array;
  fileName: string;
  contentType: string;
}
export interface MediaUploadTransportOptions {
  getSession: (platform: MediaPlatform) => Promise<SessionContext>;
  readAsset: (src: string) => Promise<MediaAsset | null>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number; // 默认 20_000
}
export function buildMediaUploadRequest(
  platform: MediaPlatform,
  session: SessionContext,
  asset: MediaAsset,
): { url: string; init: RequestInit };
export function parseMediaUploadResponse(platform: MediaPlatform, payload: unknown): { url: string };
export function createSessionMediaUploader(options: MediaUploadTransportOptions): MediaUploader;
```

语义：
- 默认 endpoint：`wechat-mp` → `https://mp.weixin.qq.com/cgi-bin/filetransfer?action=upload_material`；`xiaohongshu` → `https://creator.xiaohongshu.com/api/media/upload`。测试通过 `fetchImpl` 拦截，不发真实请求。
- 请求：`POST` + `Cookie: session.cookieHeader` + `User-Agent: session.userAgent` + `multipart/form-data; boundary=...`（手工拼接，无依赖；body 含 `filename` 与字节）。微信带 `urlToken` 时附加 `?token=`。
- `getSession` 抛 `SessionNotReadyError`/`SessionExpiredError`/`HumanActionRequiredError` → 映射 `MediaUploadUnavailableError`（`reason` 对应），错误信息**不含 cookie/token**。
- `readAsset` 返回 `null`（本地文件不存在 / 无法解析）→ `MediaUploadAssetError`。
- HTTP 401/403 → `MediaUploadUnavailableError("session_expired")`；其他非 2xx → 普通 `Error("http <status>")`；超时 → `Error("timeout")`（由 `rewriteMarkdownMedia` 归为 WARN）。
- 响应解析：微信取 `url` / `cdn_url` / `data.url`；小红书取 `data.url` / `url`；无 https URL → 抛错（WARN）。
- 默认 `readAsset`（main 注入）：仅读 `file:` / 绝对路径 / 相对路径；http(s) 远程图片返回 `null`（→ WARN，提示手动拖入）。不读取真实 secret，不写日志。

### 3.4 X 合规复制（`packages/core/src/studio/tweet.ts`）

```ts
export const X_TWEET_LIMIT = 280;
export type TweetWarningCode = "LINK_STRIPPED" | "TWEET_TRUNCATED" | "TWEET_EMPTY";
export interface TweetWarning { code: TweetWarningCode; message: string; }
export interface CompliantTweet {
  text: string;
  truncated: boolean;
  removedLinks: string[];
  warnings: TweetWarning[];
}
export function buildCompliantTweet(input: {
  title?: string;
  markdown: string;
  limit?: number; // 默认 280
}): CompliantTweet;
export function buildComposerUrl(text: string): string;
```

语义：
- 正文使用既有 `plainText(parseMarkdown(markdown))`；`title` 非空时前置 `title\n\n`，整体 `trim`。
- 去除全部 `https?://...` 外链（记录 `removedLinks` 与 `LINK_STRIPPED`），再压缩连续空白。
- 按 Unicode code point 截断到 `limit`，追加 `…` 并置 `truncated` + `TWEET_TRUNCATED`。
- 清洗后为空 → `text: ""` + `TWEET_EMPTY`；handler 返回 `TWEET_EMPTY` 错误，不写剪贴板。
- `buildComposerUrl` 返回 `https://x.com/intent/tweet?text=<encodeURIComponent(text)>`；**只打开，不提交**。

### 3.5 模块三 IPC

| Channel | 请求 | 成功 data |
|---|---|---|
| `platforms:sync-batch` | `{ platforms?: PlatformId[]; requestId?: string }` | `{ results: Array<{ platform; status; snapshot?; errorCode? }>; remainingQuota }` |
| `studio:push-drafts-batch` | `{ draftId; platforms: DraftTargetPlatform[]; cardPages? }` | `{ draftId; results: Array<{ platform; status; remoteDraftId?; url?; warnings?; errorCode? }> }` |
| `x:copy-compliant-tweet` | `{ draftId? \| markdown; title? }` | `{ copied: true; text; composerUrl; warnings }` |

- 批量同步状态：`succeeded / session_expired / human_action_required / session_not_ready / missing_cookie / failed`。
- 批量推草稿状态：`pushed / copy_required / guardrail_blocked / session_expired / human_action_required / session_not_ready / push_not_configured / draft_unsupported / failed`。
- 批量同步每个平台使用独立 requestId `${requestId}:${platform}` 进行 `reserve/commit/rollback`；失败只回滚该平台，`remainingQuota` 为最终剩余。
- 批量推草稿流程：**素材重写 → Guardrail（对重写后 Markdown）→ 串行 transport**；`x` 平台直接返回 `copy_required`（不调 transport）；成功/会话失败回写排期状态（见 §4.6）。
- X 复制 handler：`buildCompliantTweet` → 空文本返回 `TWEET_EMPTY` → `clipboard.writeText(text)` → `shell.openExternal(composerUrl)`；剪贴板或 shell 缺失返回 `COMPOSER_UNAVAILABLE`。响应不得含 Cookie/Token。
- 默认延迟 800–1500ms；main 通过 `runSerial` 的真实 `sleep`/`random` 执行，测试注入 fake。

## 4. 模块四契约：排期引擎

### 4.1 类型（`packages/core/src/schedule/types.ts`）

```ts
import type { DraftTargetPlatform } from "../studio/draft-first.ts";

export type ScheduleStatus =
  | "draft"             // 未排期本地草稿
  | "scheduled"         // 已设定目标时间与平台
  | "ready_in_draftbox" // 已推入平台官方草稿箱，待人工发布
  | "completed"         // 用户确认已发布归档
  | "attention_needed"; // 预检未通过 / 会话过期

export interface ScheduleItem {
  id: string;
  draftId: string;
  platform: DraftTargetPlatform;
  plannedAt: string | null; // ISO；draft 状态可为 null
  status: ScheduleStatus;
  lastError?: string;
  remindedAt?: string;
  guardrailPassed: boolean;
  remoteDraftId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleCreateInput {
  draftId: string;
  platform: DraftTargetPlatform;
  plannedAt?: string | null;
  guardrailPassed?: boolean;
}
export interface ScheduleScanItem extends ScheduleItem { overdueMs: number; }
export interface ScheduleScanResult {
  now: string;
  due: ScheduleScanItem[];     // scheduled && plannedAt <= now && !remindedAt
  catchUp: ScheduleScanItem[];  // due && overdueMs <= 24h
  stale: ScheduleScanItem[];    // due && overdueMs > 24h
  summary: { dueCount: number; catchUpCount: number; staleCount: number; message: string | null };
}
```

### 4.2 Store（`packages/core/src/schedule/schedule-store.ts`）

```ts
export const SCHEDULE_STORAGE_KEY = "schedule/items.json";
export class ScheduleError extends Error { readonly code: string; }
export class ScheduleStore {
  constructor(
    storage: Pick<StorageDriver, "readJson" | "writeJson">,
    options?: { now?: () => Date; idFactory?: () => string },
  );
  async list(): Promise<ScheduleItem[]>;
  async create(input: ScheduleCreateInput): Promise<ScheduleItem>;
  async reschedule(id: string, plannedAt: string): Promise<ScheduleItem>;
  async complete(id: string): Promise<ScheduleItem>;
  async markReady(id: string, remoteDraftId?: string): Promise<ScheduleItem>;
  async markAttention(id: string, reason: string): Promise<ScheduleItem>;
  async markReminded(ids: readonly string[], remindedAt?: string): Promise<ScheduleItem[]>;
  async markReadyForDraft(draftId: string, platform: DraftTargetPlatform, remoteDraftId?: string): Promise<ScheduleItem[]>;
  async markAttentionForDraft(draftId: string, platform: DraftTargetPlatform, reason: string): Promise<ScheduleItem[]>;
  async remove(id: string): Promise<boolean>;
  async scan(now?: Date): Promise<ScheduleScanResult>;
}
```

语义：
- 持久化键固定 `schedule/items.json`；`list` 按 `plannedAt` 升序（`null` 置后）再按 `createdAt` 升序；损坏 JSON 抛 `ScheduleError("corrupt_store")`，不静默清空。
- `create`：`draftId` 非空 ≤ 256；`platform` ∈ `DRAFT_TARGETS`；`plannedAt` 为 `null`/缺省 → `draft`，合法 ISO → `scheduled`；非法值抛 `ScheduleError("invalid_input")`；`id` 由注入 `idFactory`（默认 `crypto.randomUUID()`）生成，重复则重试。
- 状态机：`reschedule` 仅接受 `draft|scheduled|attention_needed` → `scheduled`，并清空 `remindedAt`/`lastError`；`markReady` → `ready_in_draftbox`；`markAttention` → `attention_needed` 且写 `lastError`；`complete` 接受 `scheduled|ready_in_draftbox|attention_needed` → `completed`（已 `completed` 视为幂等返回）；其余抛 `ScheduleError("invalid_transition")`；未知 id 抛 `ScheduleError("not_found")`。
- `scan`：`due` 仅取 `status === "scheduled" && plannedAt !== null && plannedAt <= now && !remindedAt`；`catchUp` 为 `overdueMs <= 24h`，`stale` 为 `> 24h`；`summary.message` 在 `catchUpCount > 0` 时为 `您有 ${catchUpCount} 条定时创作计划已到时间`，否则 `null`。
- 并发写：内部 promise 串行链，避免 `list`+`write` 丢更新；每次写回全量数组。

### 4.3 调度器（`packages/core/src/schedule/scheduler.ts`）

```ts
export interface ScheduleNotification {
  title: string;
  body: string;
  dueCount: number;
  itemIds: string[];
}
export interface ScheduleSchedulerOptions {
  store: ScheduleStore;
  notify: (notification: ScheduleNotification) => void | Promise<void>;
  intervalMs?: number;       // 默认 60_000
  setIntervalFn?: typeof setInterval;
  clearIntervalFn?: typeof clearInterval;
  now?: () => Date;
  onError?: (error: unknown) => void; // 默认 console.warn
}
export class ScheduleScheduler {
  constructor(options: ScheduleSchedulerOptions);
  start(): void;
  stop(): void;
  tick(now?: Date): Promise<ScheduleScanResult>;
}
```

语义：
- `start()` 立即执行一次 `tick()`，随后按 `intervalMs`（默认 60s）重复；`stop()` 幂等并清除 timer。
- `tick()` 调用 `store.scan(now)`；若 `catchUp.length > 0` 调一次 `notify({ title: "创作排期提醒", body: summary.message, dueCount, itemIds })`，成功后 `store.markReminded(catchUp ids)`。
- `notify` 失败：调用 `onError`，**不**标记 `remindedAt`，下一 tick 重试；调度器继续运行。
- 重叠保护：上一 tick 未完成时跳过本次。
- **绝不**推草稿、发布、打开平台页面；只通知。

### 4.4 主进程编排（`apps/desktop/src/main/schedule.ts`）

```ts
export interface ScheduleServices {
  store: ScheduleStore;
  scheduler: ScheduleScheduler;
  dispose: () => void;
}
export function createScheduleServices(options: {
  storage: StorageDriver;
  notify: (notification: ScheduleNotification) => void | Promise<void>;
  now?: () => Date;
  intervalMs?: number;
}): ScheduleServices;
```

- main 在 `createDesktopServices` 中创建 store/scheduler；`launchDesktopApp` 启动调度器，`app` 退出时 `dispose()`。
- 默认 `notify`：Electron `Notification.isSupported()` 为真时 `new Notification({ title, body }).show()`；无论是否有 Electron 都调用可注入的 `onCompanionNotify`（默认 no-op）。
- 启动补偿：`app.whenReady()` 后立即 `tick()`，若 `catchUpCount > 0` 显示一次汇总通知。

### 4.5 模块四 IPC

| Channel | 请求 | 成功 data |
|---|---|---|
| `schedule:list` | 无 | `{ items: ScheduleItem[]; scan: { dueCount; catchUpCount; staleCount; message } }` |
| `schedule:create` | `{ draftId; platform; plannedAt?: string \| null; guardrailPassed?: boolean }` | `{ item: ScheduleItem }` |
| `schedule:reschedule` | `{ id; plannedAt: string }` | `{ item: ScheduleItem }` |
| `schedule:complete` | `{ id }` | `{ item: ScheduleItem }` |

- 错误映射：非法 payload → `INVALID_PAYLOAD`；`not_found` → `SCHEDULE_NOT_FOUND`；其余 `ScheduleError` → `SCHEDULE_INVALID`。
- 响应只含排期字段，不含 Cookie/Token。

### 4.6 与批量推草稿的联动

- `studio:push-drafts-batch` 每个平台成功后调用 `store.markReadyForDraft(draftId, platform, remoteDraftId)`，把匹配 `scheduled` 项转为 `ready_in_draftbox`。
- 返回 `session_expired|human_action_required|session_not_ready` 时调用 `store.markAttentionForDraft(draftId, platform, status)`，转为 `attention_needed` 并记录 `lastError`。
- 该联动失败不得改变批量结果；记录 `onError`（默认 `console.warn`）。

### 4.7 排期 UI（`index.html` + `app.mjs` + `ui-state.mjs` + `styles.css`）

保留现有 `#schedule-empty`、`#schedule-draft-count`、`#schedule-subagent-count`，新增：
- 视图切换：`#btn-schedule-view-week` / `#btn-schedule-view-list`（`aria-pressed`）；容器 `#schedule-week-view` / `#schedule-list-view`。
- 周视图：`#schedule-week-label`、`#btn-schedule-prev-week`、`#btn-schedule-next-week`、`#schedule-week-grid`（周一至周日 7 列，按本地日期分组）。
- 列表视图：`#schedule-list`（按 `plannedAt` 升序；空时显示真实空态）。
- 唤醒补偿：`#schedule-catchup`（`role="alert"`，默认 `hidden`；有 `catchUpCount` 时显示汇总文案）。
- 创建：`#schedule-create-form`、`#schedule-draft`（来自真实 `workspace:snapshot.drafts`）、`#schedule-platform`（4 平台）、`#schedule-planned-at`（`datetime-local`）、`#btn-schedule-create`、`#btn-schedule-save-draft`、`#schedule-status-line`。
- 每项：平台色标 / 标题 / 本地时间 / 状态徽章 / 改期 `datetime-local` + 保存 / 完成按钮。
- 工坊推草稿区新增：`#push-platforms`（multiple）、`#btn-push-drafts-batch`、`#push-batch-status`、`#btn-copy-tweet`、`#tweet-status`；保留 `#push-platform`/`#btn-push-drafts`。
- 渲染规则：仅 `textContent`/`createElement`；禁止 `innerHTML`/`eval`/`new Function`/内联 style；颜色仅 `design-tokens.css` 变量（复用 `--status-green`/`--status-danger`/`--brand-blue`/`--text-muted`），禁止橙色与裸色。
- `ui-state.mjs` 新增纯函数：`groupScheduleItems(items)`、`buildScheduleWeek(anchorIso, items)`、`scheduleStatusLabel(status)`、`scheduleStatusTone(status)`、`renderScheduleWeek(document, container, view)`、`renderScheduleList(document, container, items)`、`renderDraftBatchResults(document, container, results)`；均有 headless 单测。

## 5. 安全与质量红线

- `packages/core` 零 `electron` 导入；`adapters/*` 零 `billing` 导入；`schedule/` 零裸色、零网络。
- 所有上传/复制错误信息不得包含 Cookie、Authorization、Bearer、CSRF、`urlToken`、文件绝对路径；测试做脱敏断言。
- 素材上传只使用注入的 `fetchImpl`；测试零真实网络。X 复制只写剪贴板 + `openExternal`，不发任何 X 请求。
- 排期只通知，不自动推草稿/发布；`remindedAt` 保证同一逾期项最多提醒一次（notify 失败除外，会重试）。
- 无新增 npm 依赖；TS 仅可擦除语法（无 `enum`/`namespace`/参数属性）；`package.json` 仅版本号变更。
- 渲染层零假数据：空列表显示空态，计数来自真实快照；时间使用本地时区展示。

## 6. File Contracts

### New
- `packages/core/src/sync/serial-queue.ts`、`packages/core/src/sync/index.ts` — 串行 + 抖动队列。
- `packages/core/src/studio/media-rewrite.ts` — Markdown 图片重写编排与 WARN。
- `packages/core/src/studio/tweet.ts` — X 合规推文清洗/截断/发帖页 URL。
- `packages/core/src/schedule/types.ts` — 5 状态与排期类型。
- `packages/core/src/schedule/schedule-store.ts` — `ScheduleStore`（StorageDriver）。
- `packages/core/src/schedule/scheduler.ts` — 60s 扫描 + 唤醒补偿通知。
- `packages/core/src/schedule/index.ts` — 统一导出。
- `apps/desktop/src/adapters/media-upload.ts` — 会话素材上传请求/解析/transport。
- `apps/desktop/src/main/schedule.ts` — 主进程 store/scheduler/通知编排。
- `tests/serial-queue.test.ts`、`tests/media-upload.test.ts`、`tests/schedule.test.ts`、`tests/schedule-ui.test.ts`（或合并进既有 renderer 测试）。

### Modified
- `packages/core/src/studio/index.ts` — 导出 `media-rewrite`、`tweet`。
- `apps/desktop/src/shared/ipc-contract.ts` — 7 个新 channel、4 个新错误码、批量/排期/X 类型。
- `apps/desktop/src/main/index.ts` — 批量 sync/push、X 复制、排期 store/scheduler 接线、Electron `Notification`/`shell` 注入。
- `apps/desktop/src/renderer/index.html`、`app.mjs`、`ui-state.mjs`、`styles.css` — 排期周/列表视图、创建/改期/完成、补偿横幅、批量推送与 X 复制 UI。
- `tests/live-adapters.test.ts`（串行/素材/X 相关）、`tests/electron-ipc.test.ts`（channel 42 / 错误码 35）、`tests/renderer-shell.test.ts`（DOM/纯函数）。
- `package.json`、`package-lock.json` — 版本 `0.1.101`。

## 7. Acceptance Cases（headless，可执行）

1. **串行抖动与失败隔离**
   - `runSerial([1,2,3], worker, { minDelayMs: 800, maxDelayMs: 1500, random: () => 0.5, sleep })`：断言严格串行、`delaysMs` 仅 2 条且均在 `[800,1500]`、第 1/最后项无延迟；worker 第 2 项抛错时 `results[1].ok === false`、第 3 项仍执行、函数不 reject。
   - `platforms:sync-batch` 三平台中一个 401：返回 3 条结果，失败平台 `session_expired`，其余 `succeeded` 且快照落库；失败平台 quota 回滚，成功平台提交。

2. **素材前置重写与优雅降级**
   - `rewriteMarkdownMedia` 成功：`![图](local://a.png)` → 上传 URL，`rewritten === 1`，无 WARN；上传器抛 `MediaUploadUnavailableError` → 原 src 保留 + `MEDIA_SESSION_UNAVAILABLE`；`readAsset` 为 null → `MEDIA_ASSET_MISSING`；普通错误 → `MEDIA_UPLOAD_FAILED`；函数永不 reject。
   - `createSessionMediaUploader`：fake fetch 断言 `POST`、`Cookie`/`User-Agent`、multipart 含文件名；401 → `MediaUploadUnavailableError`；响应解析出 CDN URL；错误字符串不含 Cookie/Token。

3. **X 合规复制体验**
   - `buildCompliantTweet` 去除 `https://...`、压缩空白、280 字符截断并带 `…`，warnings 为 `LINK_STRIPPED`/`TWEET_TRUNCATED`；纯空白 → `TWEET_EMPTY`。
   - `x:copy-compliant-tweet` 调 fake `clipboard.writeText` 恰好一次、fake `shell.openExternal` 收到 `https://x.com/intent/tweet?text=` + 编码文本；无 clipboard/shell → `COMPOSER_UNAVAILABLE`；全程 0 次 X 网络请求。

4. **ScheduleStore 5 状态与持久化**
   - `create` 无 `plannedAt` → `draft`；带合法 ISO → `scheduled`；`reschedule` 清空 `remindedAt`/`lastError`；`markReady` → `ready_in_draftbox`；`markAttention` → `attention_needed`；`complete` → `completed` 且幂等；非法转换/未知 id 抛 `ScheduleError`；`MemoryStorageDriver` 重建后数据一致；损坏 JSON 不被静默清空。

5. **60s 扫描与 24h 唤醒补偿**
   - 注入 fake timer/now：`start()` 立即 tick 并按 60s 周期；`plannedAt = now - 1h` 的 `scheduled` 项进入 `catchUp`，`notify` 收到 `您有 1 条定时创作计划已到时间` 且只通知一次，`remindedAt` 落盘；`now - 25h` 进入 `stale` 且不触发通知；notify 失败时不写 `remindedAt` 并调用 `onError`；`stop()` 后不再 tick；全程 0 次发布/推草稿。

6. **契约与 UI 静态**
   - IPC 从 35 → 42 channels、31 → 35 错误码；`isIpcChannel` 拒绝未知值；`platforms:sync-batch`/`studio:push-drafts-batch`/`x:copy-compliant-tweet`/`schedule:*` 在 handler 与白名单。
   - `index.html` 含 §4.7 全部新 ID；`ui-state.mjs` 纯函数按本地日期分组、状态文案正确；`app.mjs` 无 `innerHTML`/`eval`；`styles.css` 无裸色/橙色；`packages/core` 无 `electron` 导入；空数据渲染真实空态（无假日程）。

## 8. 完成门槛

- `npm run lint`、`npm run typecheck`、`npm test`、`npm run build`、`./scripts/verify.sh` 全部退出码 0。
- 新增测试覆盖 §7 六项；既有测试仅按契约计数/形状做必要更新（35→42、31→35）。
- 零新增 npm 依赖；secret 扫描无命中；`packages/core` 无 Electron、`adapters` 无 billing。
- 若未实际启动 Electron GUI，明确记录「视觉证据未采集」；通知/剪贴板/发帖页由 fake 单测覆盖。
- 在全新只读上下文完成 Gate 1.5 Anti-Slop Review。
