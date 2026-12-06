# Spec (Gate 1): 实机真实能力落地（BYOK 全链路 + 本地草稿 + Wechatsync/OpenCLI 驱动移植）

- Date: 2026-12-06
- Workstream: `slice-8-real-capabilities-and-drivers`
- Branch: `feat/slice-8-real-capabilities-and-drivers`
- Status: approved（Gate 1；实现授权来自本次任务指令）
- Depends on: slice-1 ~ slice-7（`2026-12-06-slice-7-serial-adapters-and-schedule` 已通过）
- Gate 0 anchors: `.ai/specs/00-prd-full.md` §3、§4、§6；`.ai/specs/01-tech-baseline.md`；`.ai/specs/02-macos-ui-v7-reference.md`
- 能力基准（唯一事实来源）: `.ai/specs/03-real-capabilities-oss-reference.md`

## 1. Goal & Non-Goals

**Goal**
1. **解除 BYOK 阻断**：`briefing:generate` 不再因 `tier === "free"` 返回 `PRO_PLAN_REQUIRED`；只要 Vault 内配置了 API Key 即可生成，并写回 `runtime`；`briefing-engine.ts` 默认值提升为 `4096` tokens / `60000ms`；上游 `401/403/429/5xx` 归一为脱敏错误。
2. **真对话**：`chat-reply` 子代理读取 Vault BYOK 配置 + `STYLE.md` + 最近简报/快照/草稿摘要，真正调用 OpenAI 兼容 `llmClient.complete`；未配置 Key 时返回中文引导；永不返回 `收到：${message}` 假回显。
3. **LLM 测活与预设**：新增 `llm:test-connection`（`baseUrl + /chat/completions`，`max_tokens: 8`）与 UI 一键预设 DeepSeek / OpenAI / Ollama。
4. **本地草稿**：新增 `drafts:create` IPC 与工坊 `#btn-new-draft`，无需外部 MCP 即可从零起草；写入 `runtime` 的 `DRAFTS_KEY`。
5. **真机登录**：`#platform-grid` 登录按钮直接走 `platforms:session-start` 弹出隔离 `BrowserWindow`；X 提供固定目标 `x:open-composer`（`shell.openExternal`）。
6. **页面上下文执行器**：`SessionCaptureManager.evaluateInPage(platform, targetUrl, script)` 复用 `persist:mediadesk-<platform>` 会话，在同源页面内执行脚本；检测登录跳转/验证码 → `show()/focus()` + `human_action_required`，绝不求解验证码。
7. **真实驱动移植**：微信公众号（Wechatsync）、小红书与抖音（OpenCLI）的真实接口/选择器封装为纯函数 + 页面脚本，接入 `runDefaultSync` 与推草稿链路。

**Non-Goals**
- 不自动发布、不自动点击平台「发布」按钮；只建草稿/存草稿。
- 不求解/绕过 CAPTCHA、滑块、扫码、短信验证；只提示人工介入。
- 不猜 X GraphQL `queryId`/加密头；X 仅合规复制 + `openExternal` + 主页粉丝提取。
- 不修改 `apps/desktop/src/api-server/local-api.ts` 的本地 REST 语义（其 `PRO_PLAN_REQUIRED` 字符串不在 IPC 范围内）。
- 不实现图床/云存储；图片仍走平台已登录会话素材接口。
- 新增 npm 依赖为零；`packages/core` 永不引入 `electron`；`adapters/*` 永不引入 `billing`。
- 不读取/记录真实 Cookie、Token、API Key；测试全程零真实网络。
- 不改安装包签名 / CI；版本仅推进到 `0.1.102`。

## 2. 现状与改动边界

已存在并复用：
- `apps/desktop/src/main/index.ts`：`briefing:generate` 在 `deps.ledger.tier === "free"` 时直接 `fail("PRO_PLAN_REQUIRED")`；`chat-reply` 注册返回 `收到：...`；`runDefaultSync`/`fetchLiveMetrics` 已是同步入口；`createDesktopServices` 构造 vault/storage/runtime/llmClient/sessions。
- `apps/desktop/src/core/briefing-engine.ts`：`DEFAULT_MAX_TOKENS = 800`、`DEFAULT_TIMEOUT_MS = 20000`；`createOpenAiCompatibleClient`。
- `apps/desktop/src/main/session-capture.ts`：`SessionWindow` 只有 `loadURL/show/focus/close/isDestroyed/currentUrl/pageTitle/readPageText/on`，无页面脚本执行。
- `packages/core/src/facade/media-desk-runtime.ts`：`BRIEFINGS_KEY`/`DRAFTS_KEY`，`generateBriefing` 追加；草稿类型 `DraftRecord`。
- `apps/desktop/src/shared/ipc-contract.ts`：42 channels / 35 错误码（含 `PRO_PLAN_REQUIRED`）。
- 渲染层：`#platform-grid` 登录按钮当前走 `platforms:qr-login` 静态元数据；`#llm-form` 只有手填字段；无 `#btn-new-draft`。

## 3. BYOK LLM 契约

### 3.1 `briefing:generate`（main）

- 删除 `tier === "free"` 的 `PRO_PLAN_REQUIRED` 分支与对应 quota `reserve/commit/rollback`（BYOK 不消耗配额；响应 `remainingQuota` 保持调用前值）。
- 保留 Key/模型空值校验（`MISSING_API_KEY` / `INVALID_LLM_CONFIG`）。
- 生成成功后调用 `runtime.saveBriefing(briefing)` 持久化；持久化失败不得吞掉主结果，返回成功并将错误写日志（不含 Key）。
- 响应沿用 `BriefingResponse`，新增可选 `id`（持久化记录 id）。

### 3.2 `chat-reply`（main）

- 新增纯函数 `apps/desktop/src/core/chat-prompt.ts`：
  ```ts
  export interface ChatPromptInput {
    styleMarkdown?: string;
    briefings?: Array<{ summary: string; generatedAt: string }>;
    snapshots?: Array<{ platform: string; accountName: string; followers: number; viewsLast7d: number }>;
    drafts?: Array<{ title: string; updatedAt?: string }>;
    message: string;
  }
  export function buildChatPrompt(input: ChatPromptInput): string;
  ```
- 规则：`STYLE.md` 截断 ≤ 4000 字符；简报摘要取最新 ≤ 2 条、每条 ≤ 2000 字符；快照 ≤ 5 条；草稿标题 ≤ 10 条；无上下文时仍生成合法提示词；输出确定性（排序稳定，无时间戳注入）。
- handler：读 `readLlmSettings(vault)` → 无 Key/模型返回中文引导 `请先在「账号 → BYOK LLM 配置」填入 API Key 与模型`；有则 `llmClient.complete(prompt, { maxTokens: 4096, timeoutMs: 60000 })`，返回 `{ reply }`；上游错误返回脱敏中文错误（不包含 Key），绝不返回 `收到：`。
- `STYLE.md` 读取失败（不存在）视为空，不阻断。

### 3.3 测活 `apps/desktop/src/core/llm-connection.ts`

```ts
export interface LlmProbeConfig { apiKey: string; model: string; baseUrl?: string; }
export interface LlmProbeResult {
  ok: boolean; latencyMs: number; model: string;
  status?: number; message?: string;
}
export async function probeLlmConnection(
  config: LlmProbeConfig,
  options?: { fetchImpl?: typeof fetch; now?: () => number; timeoutMs?: number },
): Promise<LlmProbeResult>;
```
- URL 归一化同 `createOpenAiCompatibleClient`（去尾 `/`，默认 `https://api.openai.com/v1`）。
- 请求体 `{ model, max_tokens: 8, messages: [{ role: "user", content: "ping" }] }`；`Authorization: Bearer <key>`。
- 2xx 且可解析 → `{ ok: true, latencyMs, model }`；非 2xx/网络/超时/坏 JSON → `{ ok: false, ..., message }`，`message` 不含 Key。
- 空 Key 抛 `MissingApiKeyError`；空模型抛 `BriefingConfigError`（复用现有错误类型，保证 IPC 映射一致）。

### 3.4 IPC / UI

| Channel | 请求 | 成功 data |
|---|---|---|
| `llm:test-connection` | `{ apiKey?: string; model?: string; baseUrl?: string }` | `{ ok; latencyMs; model; status?; message? }` |
| `x:open-composer` | `{ text: string }` | `{ opened: true; url }` |

- `x:open-composer` URL 固定 `https://x.com/compose/post?text=<encodeURIComponent(text ≤ 280)>`；文本超限截断；`openExternal` 缺失 → `COMPOSER_UNAVAILABLE`；不接受调用方 URL。
- UI 新增 ID：`#llm-preset-deepseek`、`#llm-preset-openai`、`#llm-preset-ollama`、`#btn-llm-test`、`#llm-test-status`。
- `ui-state.mjs` 新增纯函数 `llmPreset(name)`，返回固定 `{ baseUrl, model }`：
  - deepseek → `https://api.deepseek.com/v1` / `deepseek-chat`
  - openai → `https://api.openai.com/v1` / `gpt-4o-mini`
  - ollama → `http://127.0.0.1:11434/v1` / `qwen2.5`（Key 占位 `ollama`）
- 预设只填充表单，必须用户点「保存」才落 Vault；测试连接不写 Vault。

## 4. 本地草稿与登录入口

### 4.1 `drafts:create`

- runtime 新增 `createDraft(input)`：`source: "local"`，标题缺省 `未命名草稿`（trim 后空同样处理），`markdown` ≤ 20000 字符（超限 `INVALID_PAYLOAD`），id `draft_<uuid>`，写入 `DRAFTS_KEY`，返回完整 `DraftRecord`（`serverId`/`sourceDocumentId` 为空串，`fetchedAt`/`importedAt` 为当前 ISO）。
- IPC `{ title?: string; markdown?: string }` → `{ draft: WorkspaceDraft }`。
- UI：工坊新增 `#btn-new-draft`；点击 → `drafts:create` → 刷新草稿列表并选中新草稿；失败在 `#draft-status-line` 展示真实错误。

### 4.2 登录入口

- `#platform-grid` 每张卡片的按钮改为调用既有 `startSession(platform)`（`platforms:session-start`），不再调用 `platforms:qr-login` 展示静态 JSON。
- 无 Electron（session start 返回不可用）→ 展示中文提示，不清空卡片。
- 新增 X 卡片动作「打开 X 发帖页」→ `x:open-composer`。

## 5. Page-Context Executor（`session-capture.ts`）

```ts
export interface SessionWindow {
  // 现有方法...
  evaluate(script: string): Promise<unknown>;
}
export interface SessionCaptureManager {
  evaluateInPage(
    platform: PlatformId,
    targetUrl: string,
    script: string,
    options?: { keepOpen?: boolean; timeoutMs?: number },
  ): Promise<unknown>;
}
```
- 复用 `persist:mediadesk-<platform>` 分区；`createElectronSessionCapture` 支持 `show: false` 的隐藏窗口。
- 执行前校验 `targetUrl` 的 origin 命中该平台 `AdapterDefinition.pageOrigin`，否则抛 `PageContextError("origin_not_allowed")`。
- 导航后读取页面文本/URL；检测挑战 → `show()/focus()` → 抛 `HumanActionRequiredError`，不执行脚本。
- 超时（默认 20000ms）→ `PageContextError("timeout")`；执行异常 → `PageContextError("script_failed")`；若会话未认证 → `SessionNotReadyError`。
- `keepOpen` 默认 `false`（执行后关窗）；`true` 时保留窗口供后续草稿填写。
- 错误信息不含 Cookie/Token。

## 6. 驱动移植契约

### 6.1 微信公众号 `apps/desktop/src/adapters/weixin-driver.ts`

- `export const WECHAT_ERROR_CODES: Readonly<Record<number, string>>`：恰好 **22** 项；必须含 `-6`/`-8`（验证码）、`200003`（登录过期）、`64507`（外链）。
- `extractWechatAuthMeta(html)` → `{ token, ticket, userName, nickName, svrTime } | null`，使用基准文档 4 条正则（`t`/`ticket`/`user_name`/`nick_name`/`time`）。
- `buildWechatFiletransferUrl(meta, seq, random)`：完整 `action=upload_material&f=json&scene=8&writetype=doublewrite&groupid=1&ticket_id=...&ticket=...&svr_time=...&token=...&lang=zh_CN&seq=...&t=...`。
- `buildWechatMaterialUploadScript(asset)`：页面内 `FormData`，字段 `type/id/name/lastModifiedDate/size/file`，解析 `{ cdn_url, content }`。
- `stripWechatExternalLinks(html)`：移除 `mp.weixin.qq.com` / `weixin.qq.com` 之外的 `<a href>`，保留文字与锚点。
- `buildWechatOperateAppmsgForm(input)`：**恰好 44 个 key**；必含 `token`、`AppMsgId: ""`、`count: "1"`、`title0`、`content0`、`cdn_url0`、`fileid0`、`auto_gen_digest0: "1"`。
- `parseWechatCreateDraftResponse(payload, token)`：返回 `{ appMsgId, editUrl }`；命中错误码 → 映射 `HumanActionRequiredError`（`-6/-8`）、`SessionExpiredError`（`200003`）、`WechatDriverError`（其他，含 `64507`）。
- `buildWechatDraftCreateScript(formUrl, formFields)`：页面内 `fetch`，`credentials: "include"`，`application/x-www-form-urlencoded`。

### 6.2 小红书 `apps/desktop/src/adapters/xiaohongshu-driver.ts`

- 常量：`XHS_PROFILE_URL = "https://creator.xiaohongshu.com/api/galaxy/creator/home/personal_info"`；`XHS_STATS_URL = "https://creator.xiaohongshu.com/api/galaxy/creator/data/note_detail_new"`。
- `parseXhsProfile(payload)` → `{ accountName: data.name, followers: data.fans_count }`。
- `parseXhsStats(payload)` → `{ viewsLast7d: data.seven.view_count, likes?, collects? }`（兼容 `like_count`/`collect_count`；缺失按 0）。
- `buildXhsSnapshot(profile, stats, platform)` → `AccountMetricSnapshot`。
- `buildXhsPublishDraftScript(input)`：在 `https://creator.xiaohongshu.com/publish/publish?from=menu_left&target=image` 填标题（`[contenteditable="true"][placeholder*="标题"]` / `input[placeholder*="标题"]` / `input[maxlength="20"]`）与正文（`.tiptap.ProseMirror`），依次尝试 `_onSaveDraft` / `_onSave` / `_onDraft`，再回退「暂存离开」/「存草稿」；**绝不点击发布**。
- 返回值只含 `{ filledTitle, savedAsDraft, remoteDraftId? }`（小红书无远端 ID 时省略）。

### 6.3 抖音 `apps/desktop/src/adapters/douyin-driver.ts`

- 常量：`DOUYIN_PROFILE_URL = "https://creator.douyin.com/web/api/media/user/info/?aid=1128"`；`DOUYIN_ITEM_LIST_URL = "https://creator.douyin.com/web/api/creator/item/list?count=50&order_by=1&fields=metrics,review,visibility&need_cooperation=true&need_long_article=true"`。
- `parseDouyinProfile(payload)` → `{ accountName: user_info.nickname, followers: user_info.follower_count }`。
- `parseDouyinItemList(payload)` → `{ viewsLast7d }`：对 `item_list`/`items` 的 `metrics.play_count` 求和，最多 50 条；缺失按 0。
- `buildDouyinSnapshot(profile, stats, platform)` → `AccountMetricSnapshot`。
- `buildDouyinDraftScript(input)`：导航 `https://creator.douyin.com/creator-micro/content/upload`，填 `input[placeholder*="填写作品标题"]` 与 contenteditable 正文，定位「暂存离开」存草稿，读取 `creation_id`（如页面暴露）；**绝不点击发布**。

### 6.4 驱动编排 `apps/desktop/src/main/page-drivers.ts`

```ts
export interface PageDriverDeps {
  evaluateInPage: (platform: PlatformId, url: string, script: string, options?: { keepOpen?: boolean; timeoutMs?: number }) => Promise<unknown>;
}
export function fetchPageContextSnapshot(deps, platform): Promise<AccountMetricSnapshot | null>;
export function createPageContextDraftTransport(deps);
export function createPageContextMediaUploader(deps);
```
- `fetchPageContextSnapshot`：按平台执行同源 `fetch` 脚本，解析为快照；失败/挑战向上抛出，由 `runDefaultSync` 映射为 `session_expired|human_action_required|session_not_ready|failed`。
- `createPageContextDraftTransport`：参数量参考既有 `createLiveDraftTransport` 结果类型；微信走素材 → 外链剥离 → `operate_appmsg`；小红书/抖音走页面填表；`remoteDraftId` 改为可选。
- `createPageContextMediaUploader`：微信图片走 `filetransfer`，返回 `cdn_url`；失败映射既有 `MediaUpload*Error`。
- `runDefaultSync`：平台 ∈ `{wechat-mp, xiaohongshu, douyin}` 且存在 `sessions` 时优先使用页面驱动；否则回退既有 `fetchLiveMetrics`。
- `createDesktopServices`：用页面驱动包装既有 `draftTransport` 与 media uploader；无 `sessions` 时保持原行为。

## 7. IPC 契约变更

- channels：`42 → 45`（新增 `drafts:create`、`llm:test-connection`、`x:open-composer`）。
- 错误码：`35 → 34`（移除 `PRO_PLAN_REQUIRED`）；新增错误码一律复用既有集合（`INVALID_PAYLOAD`、`MISSING_API_KEY`、`INVALID_LLM_CONFIG`、`SESSION_NOT_READY`、`HUMAN_ACTION_REQUIRED`、`SESSION_EXPIRED`、`COMPOSER_UNAVAILABLE`）。
- 类型新增：`DraftCreateRequest/Response`、`LlmTestConnectionRequest/Response`、`OpenComposerRequest/Response`。

## 8. File Contracts

### New
- `apps/desktop/src/core/chat-prompt.ts` — 确定性对话提示词构建。
- `apps/desktop/src/core/llm-connection.ts` — `probeLlmConnection`。
- `apps/desktop/src/adapters/weixin-driver.ts` — 微信 meta/44 字段/22 错误码/素材/外链。
- `apps/desktop/src/adapters/xiaohongshu-driver.ts` — 小红书资料/7 日/草稿页。
- `apps/desktop/src/adapters/douyin-driver.ts` — 抖音资料/作品聚合/草稿页。
- `apps/desktop/src/main/page-drivers.ts` — 快照/推草稿/素材编排。
- `tests/chat-prompt.test.ts`、`tests/llm-connection.test.ts`、`tests/weixin-driver.test.ts`、`tests/xiaohongshu-driver.test.ts`、`tests/douyin-driver.test.ts`、`tests/page-drivers.test.ts`。

### Modified
- `apps/desktop/src/main/index.ts` — 去 Pro 阻断 + briefing 持久化；真 chat-reply；`drafts:create`、`llm:test-connection`、`x:open-composer` handler；页面驱动接线。
- `apps/desktop/src/core/briefing-engine.ts` — 默认 `4096`/`60000`。
- `apps/desktop/src/main/session-capture.ts` — `SessionWindow.evaluate` + `evaluateInPage` + 隐藏窗口。
- `apps/desktop/src/adapters/base-adapter.ts` 与各平台 adapter — `pageOrigin`。
- `packages/core/src/facade/media-desk-runtime.ts` — `saveBriefing`、`createDraft`。
- `apps/desktop/src/shared/ipc-contract.ts` — 45 channels / 34 错误码 / 新类型。
- `apps/desktop/src/renderer/index.html`、`app.mjs`、`ui-state.mjs`、`styles.css` — 新草稿按钮、预设/测活、登录按钮、X 发帖页。
- `tests/electron-ipc.test.ts`、`tests/renderer-shell.test.ts`、`tests/briefing-engine.test.ts`、`tests/session-capture.test.ts`、`tests/live-adapters.test.ts` — 计数/文案/形状更新。
- `package.json`、`package-lock.json`、`packages/dsh-plugin/src/index.ts` — 版本 `0.1.102`。

## 9. Acceptance Cases（headless，可执行）

1. **BYOK 简报解除阻断并持久化**
   - free tier + 已配置 Key：`briefing:generate` 成功，`ledger` 无 `reserve/commit` 调用，`remainingQuota` 不变，`runtime` 中出现该简报记录；未配置 Key → `MISSING_API_KEY`；空模型 → `INVALID_LLM_CONFIG`；响应与日志均不含 Key。
   - `briefing-engine` 默认请求体 `max_tokens === 4096`，超时 `60000`；上游 401/429/500 返回脱敏错误且不含 Key。

2. **chat-reply 真调用**
   - fake `llmClient` 收到包含 `STYLE.md` 摘要、最新简报、快照、草稿标题与用户消息的确定性提示词；返回真实回复；未配置 Key → 中文引导且 0 次 LLM 调用；上游错误 → 脱敏回复；任何路径均不出现 `收到：`。

3. **LLM 测活与预设**
   - `probeLlmConnection` 断言 URL/Authorization/`max_tokens: 8`；2xx → `ok: true` 且 `latencyMs` 由注入时钟计算；非 2xx/坏 JSON → `ok: false` 且 `message` 不含 Key；空 Key/模型抛对应错误。
   - `llmPreset` 三个预设返回精确 `baseUrl`/`model`；`index.html` 含全部 5 个新 ID；`app.mjs` 无 `innerHTML`/`eval`。

4. **本地草稿**
   - `drafts:create` 空 payload → 标题 `未命名草稿`、`source: "local"`、写入 `DRAFTS_KEY`；超长 markdown → `INVALID_PAYLOAD`；响应 `draft.id` 唯一；`#btn-new-draft` 存在且调用该 channel。

5. **登录与 X 发帖页**
   - `#platform-grid` 按钮调用 `startSession`（源内断言 `platforms:session-start`），不再以 `platforms:qr-login` 为登录主路径；无 sessions 时提示 `SESSION_NOT_READY` 文案。
   - `x:open-composer` 调 fake `openExternal` 一次，URL 固定 `https://x.com/compose/post?text=`；>280 字符截断；无 `openExternal` → `COMPOSER_UNAVAILABLE`；拒绝任意 URL。

6. **Page-Context Executor**
   - 已认证 + 白名单 origin → 脚本结果透传；`pageOrigin` 不匹配 → `PageContextError("origin_not_allowed")`；页面出现验证码 → 窗口 `show/focus` 各 1 次并抛 `HumanActionRequiredError`，脚本 0 次执行；超时 → `PageContextError("timeout")`；未认证 → `SessionNotReadyError`。

7. **微信驱动**
   - `extractWechatAuthMeta` 从基准样例 HTML 取 5 字段；`WECHAT_ERROR_CODES` 恰好 22 项且含 4 个锚点；`buildWechatOperateAppmsgForm` 恰好 44 个 key 且含 7 个必备字段；`stripWechatExternalLinks` 去外链留文字；错误码 `-6` → `HumanActionRequiredError`、`200003` → `SessionExpiredError`、`64507` → `WechatDriverError`；素材脚本含 `filetransfer` 与 6 个表单字段。

8. **小红书 / 抖音驱动**
   - `parseXhsProfile`/`parseXhsStats` 映射 `name`/`fans_count`/`seven.view_count`；`parseDouyinProfile` 映射 `nickname`/`follower_count`；`parseDouyinItemList` 聚合 `play_count` 且最多 50 条；两个草稿脚本包含基准选择器与「存草稿/暂存离开」，源码断言不含发布点击；`fetchPageContextSnapshot` 经 fake `evaluateInPage` 返回真实快照形状。

9. **契约与红线**
   - IPC 45 channels / 34 错误码；`isIpcChannel` 拒绝未知值；三个新 channel 在 handler 与白名单。
   - `packages/core` 无 `electron` 导入；`adapters/*` 无 `billing` 导入；零新增依赖；secret 扫描无命中；`npm run lint/typecheck/test/build` 与 `./scripts/verify.sh` 全绿。

## 10. 完成门槛

- `./scripts/verify.sh` 退出码 0（lint + tsc + test + build + secret scan）。
- 新增测试覆盖 §9 全部用例；既有测试仅按契约做必要更新（42→45、35→34、`收到：`、`max_tokens 800`）。
- `packages/core` 零 Electron、`adapters` 零 billing、零新增 npm 依赖。
- 未启动 Electron GUI 时明确记录「视觉证据未采集」；页面驱动以 fake `evaluateInPage`/fake fetch 覆盖。
- 在全新只读上下文完成 Gate 1.5 Anti-Slop Review。
