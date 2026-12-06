# Spec (Gate 1): Draft-First 推入草稿箱、3:4 卡片与公众号渲染、左聊右改与合规预检

- Date: 2026-12-06
- Workstream: `slice-3-card-renderer-and-guardrail`
- Branch (Actual): `feat/slice-3-card-renderer-and-guardrail`
- Status: approved（Gate 1；实现授权来自本次任务指令）
- Depends on: `2026-12-06-slice-1-core-and-mcp-hub`、`2026-12-06-slice-2-macos-win-shell`、`2026-12-06-electron-desktop-app`
- Gate 0 anchors: `.ai/specs/00-prd-outline.md`（Draft-First、Markdown 成品渲染、左聊右改、STYLE.md、合规预检）、`.ai/specs/01-tech-baseline.md`（`studio/`）、`.ai/specs/2026-12-06-slice-2-macos-win-shell/spec.md`（18 IPC channel 基线）

## 1. Goal & Non-Goals

**Goal**
1. **Draft-First 硬约束**：`wechat-mp` / `xiaohongshu` / `douyin` 只存在“推入草稿箱”路径；核心包不导出任何 publish 函数，运行时没有发布模式，桌面默认不自动推送。推送前自动执行合规预检，存在阻断项时拒绝推送。
2. **确定性 Markdown 渲染**：在 `packages/core/src/studio/` 实现无第三方依赖的 Markdown 子集解析；小红书 3:4 卡片（1080×1440，`apple/paper/ink` 三主题）生成自包含 HTML 与逐页 PNG 离屏捕获编排；公众号富文本主题转换器输出带内联样式的 HTML。
3. **颜色单一事实源**：`packages/core/src/studio/*` 与 `apps/desktop/src/main/*` 零颜色字面量；卡片/公众号的所有颜色值只能来自 `design-tokens.css`（新增 `.studio-theme-*` token 块），由运行时解析后注入输出。
4. **左聊右改**：选中草稿后，左栏聊天变为该草稿的上下文改稿（`studio:edit action=rewrite`），右侧编辑器支持显式保存、撤销/重做；撤销栈按 `draftId` 隔离、上限 100 步；`STYLE.md` 注入改稿提示词。
5. **合规预检**：纯函数 `runGuardrail` 检查敏感词、外链规则、平台字数上限、卡片 3:4 比例；以 `guardrail` 子代理与 `studio:guardrail` IPC 双入口复用同一实现；`studio:push-drafts` 内部强制预检。
6. 全部业务逻辑可在无 Electron、无显示器、无新增依赖的 headless `node --test` 中验证；现有 146 项测试保持全绿。

**Non-Goals**
- **不接入真实平台发布/草稿箱 API**：本切片定义 `DraftPushTransport` 注入点并持久化推送意图；未配置 transport 时桌面返回 `PUSH_NOT_CONFIGURED`。真实微信/小红书/抖音草稿箱 HTTP 适配留待后续切片。
- 不提供任何 publish / auto-publish / 定时发布入口；不伪造“已发布”状态。
- 不做所见即所得编辑器、协同编辑、输入即预览；右侧编辑为 textarea + 显式保存。
- 撤销历史不落盘（跨重启清空）；只持久化草稿正文/标题。
- 不支持完整 Markdown（表格、脚注、原始 HTML、图片）；原始 HTML 一律转义，远程图片/字体不加载。
- 不改动适配器、billing、license、quota、MCP 传输、打包/签名/自动更新；不新增运行时或开发依赖；TS 仅可擦除语法。
- 不改变 `server` / `dsh-plugin` / `mobile-ios` 既有 `pushDraft` 契约（它只更新本地状态，不发布）。

## 2. Architecture & Data Flow

```
Markdown (draft/editor)
  ├─ parseMarkdown → MarkdownBlock[]
  ├─ buildCardPages → CardPage[1080×1440] ─ renderCardPageHtml(tokens) ─ Electron offscreen capturePage → PNG
  ├─ renderWechatHtml(blocks, theme, tokens) → 内联样式 HTML（可复制）
  └─ runGuardrail(plainText, platform, cardPages?) → findings
                                                   ├─ studio:guardrail（同步预览）
                                                   ├─ guardrail 子代理（DSH/移动端/自动化）
                                                   └─ studio:push-drafts 前置门禁（阻断则不调用 transport）
```

- `design-tokens.css` 是唯一颜色源：`parseDesignTokens` 解析 `:root` 与 `.studio-theme-{apple|paper|ink}`，递归解析 `var()`；渲染器只接收解析后的 token map。
- 草稿编辑会话位于主进程内存：`EditSessionStore` 以 `draftId` 为键，`undo stack` 保存历史 Markdown；每次 save/rewrite/undo/redo 都通过 `runtime.saveDraft` 持久化正文。
- `STYLE.md` 由 `storage.readText("style/STYLE.md")` 读取并注入提示词，不写入快照以外的新字段。
- 卡片 PNG 仅由 Electron 主进程离屏窗口生成；主进程 handler 可注入 `captureCardHtml`，headless 测试用 fake capture；未注入时返回 HTML 且 `captured:false`。

## 3. Core Contracts

### 3.1 Markdown & tokens
- `parseMarkdown(markdown: string): MarkdownBlock[]`：CRLF 归一化；支持标题（1–6 级）、段落、无序/有序列表、引用、围栏代码、分隔线；块顺序与原文一致，空行分块，段落内换行保留。
- `renderInlineHtml(text): string`：先转义 `& < > " '`，再支持 `**粗体**`、`*斜体*`、`` `代码` ``、`[文本](https://…)`；仅允许 `http/https` 链接，其余按纯文本；原始 HTML 不执行。
- `plainText(blocks): string`、`countChars(text): number`（Unicode 码点，非 UTF-16 长度）。
- `parseDesignTokens(cssText): { root: TokenMap; themes: Record<StudioTheme, TokenMap> }`；`resolveStudioTheme(tokens, theme): TokenMap` 递归展开 `var()`，循环引用返回空值且不抛异常。
- `StudioTheme = "apple" | "paper" | "ink"`；必需 token：`--studio-bg`、`--studio-fg`、`--studio-muted`、`--studio-accent`、`--studio-rule`、`--studio-quote-bg`、`--studio-code-bg`、`--studio-title`。

### 3.2 Xiaohongshu 3:4 cards
- `CARD_WIDTH = 1080`、`CARD_HEIGHT = 1440`（严格 3:4）。
- `buildCardPages({ markdown, title?, theme? }): CardPage[]`：`CardPage = { index, width, height, title?, blocks }`。
- 分页权重确定：标题 3；标题块 `2+ceil(chars/18)`；段落 `1+ceil(chars/20)`；引用 `2+ceil(chars/22)`；列表 `1+Σ(1+ceil(item/22))`；代码 `2+行数`；分隔线 1；每页容量 **20**，超容量换页，单块超容量独占一页。
- `renderCardPageHtml(page, { total, theme, tokens }): string`：自包含 UTF-8 HTML；`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">`；布局 CSS 只使用 `var(--studio-*)`；尺寸固定 `1080px × 1440px`，`box-sizing:border-box`，`overflow:hidden`；主题类 `studio-theme-{theme}`。
- `renderCardHtmlPages(pages, opts): string[]`：按页序返回 HTML。
- 不加载远程字体/图片；正文/标题经 `renderInlineHtml` 转义。

### 3.3 WeChat rich-text theme
- `renderWechatHtml(blocks, { title?, theme, tokens }): string`：语义化 `<h1>/<h2>/<p>/<ul>/<ol>/<li>/<blockquote>/<pre><code>/<hr>`；所有颜色/背景/边框使用解析后的 `--studio-*` token 值写入内联样式；无 `<script>`、无事件属性、无 `javascript:` URL。
- 公众号编辑器要求的粘贴友好性由内联样式保证；token 值只来自 `design-tokens.css`。

### 3.4 Draft-First push
- `DRAFT_TARGETS = ["wechat-mp", "xiaohongshu", "douyin"] as const`；`DraftTargetPlatform` 为其联合。
- `DraftPushTransport.pushToDraftBox({ platform, draftId, title, markdown }): Promise<{ remoteDraftId: string; url?: string }>`；接口中**不存在** publish 方法。
- `pushToDrafts(input, transport): Promise<{ mode: "drafts"; autoPublish: false; platform; remoteDraftId?; url? }>`：校验平台；transport 缺失抛 `StudioError("push_not_configured")`；任何未知平台抛 `unsupported_platform`。
- `MediaDeskRuntime` 新增：可选构造参数 `draftTransport?: DraftPushTransport`；`getDraft(id)`、`saveDraft(id, { title?, markdown? })`、`pushDraftToDrafts(id, platform)`。`DraftRecord` 增加可选 `platform`、`pushMode: "drafts"`、`remoteDraftId`、`url`。推送成功仅把 `status` 置为 `"pushed"`（本地推入草稿箱状态），绝不调用发布。

### 3.5 Undo stack / edit session / STYLE.md
- `createUndoStack<T>({ limit = 100 })`：`push(value)`（与当前值全等时忽略；清空 redo）、`undo()`、`redo()`、`canUndo`、`canRedo`、`current`、`size`；超限丢弃最旧。
- `createEditSessionStore({ limit = 100, maxSessions = 20 })`：`ensure(draftId, markdown)`、`apply(draftId, markdown)`、`undo(draftId)`、`redo(draftId)`、`status(draftId)`、`drop(draftId)`。`apply/undo/redo` 对未 `ensure` 的 `draftId` 抛 `edit_context_missing`；不同 `draftId` 的历史完全隔离；`maxSessions` 超出时淘汰最久未使用会话。
- `buildStyleSection(styleMarkdown, maxChars = 8000)`：空/空白返回 `""`；超长截断到 `maxChars` 并追加 `\n…`。
- `buildEditPrompt({ styleMarkdown, draftMarkdown, message, selection? })`：固定顺序 `个人风格 → 当前草稿 → 选段（可选） → 修改要求`；空 style 整节省略；draft ≤20000、selection ≤4000、message ≤2000。

### 3.6 Guardrail
- `runGuardrail({ title?, markdown, platform, cardPages? }): GuardrailReport`；`GuardrailReport = { platform, ok, findings, counts: { block, warn } }`；`ok` 当且仅当无 `severity:"block"`。
- 敏感词：模块内确定性词表（绝对化用语/医疗/金融/导流类），逐词扫描，finding 含 `code:"SENSITIVE_WORD"`、`term`、`offset`、`severity`；最多 50 条，按词表顺序 + 出现位置排序。
- 外链：`https?://…` 逐个提取；`wechat-mp` 仅允许 `mp.weixin.qq.com`（含子域），`xiaohongshu`/`douyin` 不允许任何外链；违规 `EXTERNAL_LINK`（block）；无法解析 `LINK_INVALID`（block）。
- 字数（Unicode 码点，去首尾空白）：`wechat-mp` 标题 64 / 正文 20000；`xiaohongshu` 20 / 1000；`douyin` 55 / 1000；超限 `TITLE_TOO_LONG` / `BODY_TOO_LONG`（block），finding 含 `limit`、`actual`。
- 3:4：对每个传入卡片页要求 `width * 4 === height * 3` 且 `width > 0`；否则 `CARD_ASPECT_RATIO`（block）。
- finding 文案不得包含 Cookie/Token/API Key；输入中的任何链接只回显 `url` 本身。

## 4. IPC & Desktop Wiring

`IPC_CHANNELS` 由 **18 → 23**；`IpcErrorCode` 由 **16 → 21**。新增 channel：

| Channel | 请求 | 成功 data | 主要失败码 |
|---|---|---|---|
| `studio:edit` | `{ draftId, action: "save"\|"rewrite"\|"undo"\|"redo", message?, selection?, markdown?, title? }` | `StudioEditResponse` | `INVALID_PAYLOAD`、`DRAFT_NOT_FOUND`、`MISSING_API_KEY`、`INVALID_LLM_CONFIG`、`EDIT_FAILED` |
| `studio:render-card` | `{ draftId? \| markdown?, title?, theme }`（两者恰一） | `StudioCardRenderResponse` | `INVALID_PAYLOAD`、`DRAFT_NOT_FOUND`、`RENDER_FAILED` |
| `studio:wechat-theme` | `{ markdown, title?, theme }` | `StudioWechatRenderResponse` | `INVALID_PAYLOAD`、`RENDER_FAILED` |
| `studio:guardrail` | `{ draftId? \| markdown?, title?, platform, cardPages? }`（恰一） | `StudioGuardrailResponse` | `INVALID_PAYLOAD`、`DRAFT_NOT_FOUND` |
| `studio:push-drafts` | `{ draftId, platform, cardPages? }` | `StudioPushResponse` | `DRAFT_NOT_FOUND`、`PUSH_NOT_CONFIGURED`、`GUARDRAIL_BLOCKED`、`INVALID_PAYLOAD` |

新增错误码：`DRAFT_NOT_FOUND`、`PUSH_NOT_CONFIGURED`、`RENDER_FAILED`、`EDIT_FAILED`、`GUARDRAIL_BLOCKED`。错误 `message` 保持固定英文摘要，不含秘密。

类型要点（写入 `ipc-contract.ts`，仅 type-only 依赖 core）：
```ts
export type StudioAction = "save" | "rewrite" | "undo" | "redo";
export interface StudioEditResponse { draftId: string; content: string; title: string; canUndo: boolean; canRedo: boolean; reply?: string; }
export interface StudioCardPageView { index: number; width: number; height: number; html: string; pngDataUrl?: string; }
export interface StudioCardRenderResponse { theme: StudioTheme; pages: StudioCardPageView[]; captured: boolean; }
export interface StudioWechatRenderResponse { theme: StudioTheme; html: string; }
export interface StudioGuardrailResponse { platform: DraftTargetPlatform; ok: boolean; findings: GuardrailFinding[]; counts: { block: number; warn: number }; }
export interface StudioPushResponse { draftId: string; platform: DraftTargetPlatform; mode: "drafts"; autoPublish: false; remoteDraftId?: string; url?: string; }
```

语义：
- `studio:edit`：`rewrite` 读取 `STYLE.md`、当前草稿（及 `selection`）构造提示词，调用注入的 `LlmClient`，结果 trim 后作为新正文；保存成功后返回 `canUndo/canRedo`。`save` 直接记录新正文/标题；`undo/redo` 在会话内切换并持久化。草稿不存在 → `DRAFT_NOT_FOUND`；无会话时 undo/redo 以当前持久化正文建立会话并返回 `canUndo:false`。改稿不消耗平台同步额度。
- `studio:render-card`：构建页并逐页生成 HTML；若 `deps.captureCardHtml` 存在则捕获为 `data:image/png;base64,…` 且 `captured:true`，否则 `captured:false`。渲染不联网。
- `studio:guardrail`：与子代理共用 `runGuardrail`；返回报告而非错误（除非输入非法/草稿缺失）。
- `studio:push-drafts`：先读取草稿并运行 `runGuardrail`（含调用方传入的 `cardPages`）；`ok:false` → `GUARDRAIL_BLOCKED` 且**不调用** transport；通过后调用 `runtime.pushDraftToDrafts`。
- `guardrail` 子代理：`createDesktopServices` 注册，输入 `{ draftId | markdown, title?, platform, cardPages? }`；返回 `GuardrailReport`；与 IPC 共享实现。子代理条显示「合规预检」。
- `createDesktopServices()` 保留 `llmClient` 供 studio 使用；`launchDesktopApp()` 在未注入 capture 时使用 `createElectronCardCapture(electron)`；窗口仍只注册 23 个 channel。

## 5. UI Contract（工坊 / 左聊右改）

在既有双栏壳与四标签上扩展，不改变标签顺序：

- **左栏聊天上下文**：`#chat-context` 显示「对话」或「改稿：{草稿标题}」；选中草稿后提交消息 → `studio:edit {action:"rewrite"}`；未选中 → 既有 `chat-reply` 子代理。切换/取消选中通过 `#btn-editor-close`，取消后恢复通用对话。
- **工坊编辑区**：草稿列表可点击选择（`#draft-list` 按钮带 `data-draft-id`）；`#editor-context`、`#draft-title`（maxlength 64）、`#draft-editor`（textarea，maxlength 20000）、`#btn-editor-save`、`#btn-editor-undo`、`#btn-editor-redo`、`#editor-status`。脏编辑不被快照轮询覆盖；保存前禁止推送。
- **卡片渲染**：`#card-theme`（`apple|paper|ink`）、`#btn-render-card`、`#card-preview`（按页 `<img class="card-page">`，`data:` PNG；无捕获时显示页数与“PNG 需桌面运行”占位）、`#card-status`。
- **公众号渲染**：`#btn-render-wechat`、`#wechat-output`（readonly textarea，展示 HTML 源码）、`#btn-copy-wechat`、`#wechat-status`。
- **合规预检**：`#guardrail-platform`（三平台）、`#btn-guardrail`、`#guardrail-summary`、`#guardrail-report`（`block`/`warn` 样式）。
- **Draft-First 推送**：`#push-platform`（仅三平台）、`#btn-push-drafts` 文案「推入草稿箱」、`#push-status`（成功显示「已推入草稿箱（未发布）」）。**不存在**发布按钮、定时推送或自动触发。
- 新增 UI 颜色全部来自 token；新增 CSS 只用 `var(--*)`；CSP 增加 `img-src 'self' data:`，其余不变；仍禁止内联脚本/样式、`innerHTML`、`eval`、远程 URL。
- 错误映射新增：`DRAFT_NOT_FOUND`「草稿不存在或已删除。」、`PUSH_NOT_CONFIGURED`「尚未配置平台草稿箱连接。」、`RENDER_FAILED`「卡片渲染失败，请重试。」、`EDIT_FAILED`「改稿失败，请重试。」、`GUARDRAIL_BLOCKED`「存在合规阻断项，请先处理。」

`ui-state.mjs` 新增纯函数（注入 fake `document`，模块顶层零 DOM）：`selectDraft`、`setEditorContent`、`markEditorSaved`、`applyStudioEditResult`、`clearDraftSelection`、`guardrailTone`、`renderDraftList(document, drafts, selectedId)`、`renderCardPages(document, pages)`、`renderGuardrailReport(document, report)`；`subagentLabel` 增加 `guardrail` 的中文类型「合规预检」。

## 6. File Contracts

| 文件 | 导出 / 职责 |
|---|---|
| `packages/core/src/studio/markdown.ts` | `parseMarkdown`、`renderInlineHtml`、`plainText`、`countChars`、`MarkdownBlock` 类型 |
| `packages/core/src/studio/tokens.ts` | `parseDesignTokens`、`resolveStudioTheme`、`StudioTheme`、`STUDIO_TOKEN_NAMES`、`TokenMap` |
| `packages/core/src/studio/card-renderer.ts` | `CARD_WIDTH/HEIGHT`、`buildCardPages`、`renderCardPageHtml`、`renderCardHtmlPages`、`CardPage` |
| `packages/core/src/studio/wechat-theme.ts` | `renderWechatHtml` |
| `packages/core/src/studio/guardrail.ts` | `runGuardrail`、`SENSITIVE_TERMS`、`PLATFORM_LIMITS`、`LINK_POLICY`、`GuardrailReport/GuardrailFinding` |
| `packages/core/src/studio/draft-first.ts` | `DRAFT_TARGETS`、`DraftPushTransport`、`pushToDrafts`、`StudioError` |
| `packages/core/src/studio/undo-stack.ts` | `createUndoStack`、`UndoStack` |
| `packages/core/src/studio/edit-session.ts` | `createEditSessionStore`、`buildStyleSection`、`buildEditPrompt` |
| `packages/core/src/studio/index.ts` | 重导出上述公开 API |
| `packages/core/src/facade/media-desk-runtime.ts` | 新增 `draftTransport`、`getDraft`、`saveDraft`、`pushDraftToDrafts`；`DraftRecord` 扩展；既有 `pushDraft` 语义不变 |
| `apps/desktop/src/main/card-capture.ts` | `renderCardPagesToPng(pages, tokens, capture)`、`createElectronCardCapture(electron)`（offscreen、secure、逐页 base64） |
| `apps/desktop/src/main/studio.ts` | `createStudioIpcHandlers(deps)`（5 个 handler）、`registerGuardrailSubagent(runtime)`；输入校验、错误映射、LLM/STYLE 注入、推送预检 |
| `apps/desktop/src/main/index.ts` | 合并 studio handlers；`DesktopIpcDependencies` 增加 `draftTransport?`、`captureCardHtml?`、`rendererDir?`；`createDesktopServices` 保留 `llmClient` 并注册 `guardrail`；`launchDesktopApp` 注入 Electron capture |
| `apps/desktop/src/shared/ipc-contract.ts` | 23 channel、21 错误码、studio 请求/响应类型、Draft-First 平台联合 |
| `apps/desktop/src/renderer/design-tokens.css` | 新增 `.studio-theme-apple/.paper/.ink` 与 8 个 `--studio-*` token；仅此文件可出现颜色字面量 |
| `apps/desktop/src/renderer/index.html` | 新增编辑器/渲染/预检/推送控件；CSP 增加 `img-src 'self' data:`；无内联脚本/样式 |
| `apps/desktop/src/renderer/styles.css` | 编辑器、卡片预览、预检列表、推送区样式；仅 `var(--*)` |
| `apps/desktop/src/renderer/ui-state.mjs` | 新增 §5 纯函数；`TYPE_TEXT.guardrail` |
| `apps/desktop/src/renderer/app.mjs` | 5 个新 channel 接线、左聊右改、撤销/重做、脏状态保护、错误映射；仅 `textContent`/`createElement` |
| `scripts/check-erasable.mjs` | 扩展到 `packages/core/src/studio` 的零颜色字面量检查；校验 8 个 `--studio-*` token 存在 |
| `tests/studio-core.test.ts` | 新增：Markdown/tokens、卡片、公众号、guardrail、draft-first、undo/edit/STYLE 的确定性单测 |
| `tests/electron-ipc.test.ts` | 通道 18→23；5 个 handler（成功/校验/错误/预检门禁/子代理/无秘密）；fake LLM 与 fake capture |
| `tests/renderer-shell.test.ts` | 新控件、CSP、无发布入口、ui-state 新纯函数（fake DOM）、studio channel 白名单 |
| `tests/subagents-and-runtime.test.ts` | `getDraft`/`saveDraft`/`pushDraftToDrafts` 持久化与错误 |

## 7. Invariants / Security / Cross-Platform

- **Draft-First 红线**：核心包不导出 publish；`DraftPushTransport` 无 publish；运行时无发布方法；renderer 无发布按钮/channel；`studio:push-drafts` 必须先通过 `runGuardrail`。测试以静态扫描 + 行为断言双重覆盖。
- **颜色红线**：`design-tokens.css` 之外（含 core studio 与 main）不得出现 `#hex`/`rgb(`/`rgba(`/`hsl(`；生成产物的颜色值必须能在 `design-tokens.css` 中找到；无橙色 token。
- **渲染安全**：Markdown 原始 HTML 转义；链接仅 `http/https`；卡片 HTML CSP `default-src 'none'`；离屏窗口 `sandbox:true`、`nodeIntegration:false`、`contextIsolation:true`、`webSecurity:true`；不加载远程资源。
- **秘密红线**：快照、IPC 响应、错误、日志、guardrail finding 不含 Cookie、MCP token、LLM Key、License token；`studio:edit` 只使用内存中的 LLM Key，不回传。
- **边界**：`packages/core` 不 import Electron；`studio/*` 不 import facade/desktop；renderer 不 import Node/Electron；adapters 不 import billing。
- **跨平台**：路径经 `path.join`/`resolveDataDir`；renderer 无 `C:\`、`/Users/`、`~/`；1080×1440 离屏尺寸与 960px 最小窗口兼容。
- **可测试性**：所有判断在纯函数；LLM 与 PNG 捕获注入 fake；测试不联网、不启动 GUI、不读真实秘密；新增零依赖。

## 8. Acceptance Cases（实现后须实际执行并保留输出）

1. **Draft-First 与预检门禁**
   - `node --test tests/studio-core.test.ts`：三个目标平台各调用 transport 恰好一次且参数无 publish 模式；未知平台被拒绝；模块导出不含 `publish*`；`runtime.pushDraftToDrafts` 经 `FileStorageDriver` 重开后仍为 `status:"pushed"`、`pushMode:"drafts"`、平台正确。
   - `node --test tests/electron-ipc.test.ts`：未配置 transport → `PUSH_NOT_CONFIGURED`；含外链的小红书草稿推送 → `GUARDRAIL_BLOCKED` 且 fake transport 调用次数为 0；干净草稿 → 调用一次且响应 `mode:"drafts"`、`autoPublish:false`。
   - renderer 静态断言：无 `studio:publish`、无 `btn-publish`、无“立即发布”文案；推送文案为「推入草稿箱」。

2. **小红书 3:4 卡片渲染**
   - `node --test tests/studio-core.test.ts`：已知 Markdown 的 `buildCardPages` 页数/分页位置与权重规则一致；每页 `width===1080 && height===1440` 且 `width*4===height*3`；三种主题生成的 HTML 主题类不同，均包含 `var(--studio-` 与 CSP `default-src 'none'`；颜色值全部来自 `design-tokens.css`；生成 HTML 不含 `<script`、不含远程 URL。
   - 注入 fake capture：页序一致、每页一次捕获、返回 N 个 `data:image/png;base64,`；`studio:render-card` 在无 capture 时 `captured:false` 且仍有 HTML。
   - `packages/core/src/studio` 静态扫描无颜色字面量；`npm run lint` 退出 0。

3. **公众号主题转换**
   - `node --test tests/studio-core.test.ts`：标题/段落/有序/无序/引用/代码/分隔线均转为对应 HTML；`**粗体**`、`` `代码` ``、合法 `[文本](https://…)` 正确；`<script>alert(1)</script>` 被转义；`javascript:` 链接不生成 `<a>`；内联样式颜色值全部来自解析后的 token；三主题可区分。

4. **撤销栈 / 左聊右改 / STYLE.md**
   - `node --test tests/studio-core.test.ts`：undo stack 上限 100、redo 在 push 后清空、边界无异常；以 `draft-A`/`draft-B` 隔离，A 的 undo 不影响 B；未 ensure 的 draft 抛 `edit_context_missing`；`buildEditPrompt` 顺序为 风格→草稿→选段→要求，空 STYLE 省略该节，超 8000 字符截断。
   - `node --test tests/electron-ipc.test.ts`：fake LLM 捕获的 prompt 含 `STYLE.md` 内容与草稿正文；`save→undo→redo` 返回的 content/canUndo/canRedo 正确且经 `FileStorageDriver` 重开一致；缺 Key → `MISSING_API_KEY`；空 completion → `EDIT_FAILED`；响应 JSON 无注入秘密。

5. **Guardrail 纯函数与子代理**
   - `node --test tests/studio-core.test.ts`：敏感词 finding 含 term/offset/severity 且有序；微信允许 `mp.weixin.qq.com`、拒绝其他外链；小红书/抖音拒绝全部外链；标题/正文字数按码点；1080×1440 通过、1000×1000 报 `CARD_ASPECT_RATIO`；`ok` 与 block 数量一致；finding 不含注入 token。
   - `node --test tests/electron-ipc.test.ts`：`studio:guardrail` 与 `subagents:start {type:"guardrail"}` 对同一输入返回等价报告；未知平台/空输入 → `INVALID_PAYLOAD`。

6. **UI 与 IPC 契约**
   - `node --test tests/renderer-shell.test.ts`：`IPC_CHANNELS.length===23`；`index.html` 含 `#draft-editor`、`#btn-editor-save/undo/redo`、`#card-theme`、`#card-preview`、`#wechat-output`、`#guardrail-report`、`#push-platform`、`#btn-push-drafts`、`#chat-context`；CSP 含 `img-src 'self' data:`；无内联脚本/样式/远程 URL。
   - fake DOM：`selectDraft`/`clearDraftSelection`/`applyStudioEditResult` 状态正确；`renderDraftList` 选中态正确；`renderCardPages` 生成页序与尺寸属性；`renderGuardrailReport` 区分 block/warn；`guardrail` 子代理显示「合规预检」；channel 字面量均 ∈ `IPC_CHANNELS`（含 `studio:`）。
   - `node --test tests/electron-ipc.test.ts`：fake Electron 窗口仍含四安全标志与 23 个 handler；`createElectronCardCapture` 的 fake 窗口含 `offscreen:true`、`sandbox:true`、`nodeIntegration:false`、`webSecurity:true`，`loadURL` 为 data URL，按页捕获。

7. **全量门禁与视觉证据**
   - `npm run lint && npm run typecheck && npm test && npm run build && ./scripts/verify.sh` 全部退出码 0；报告实际测试数量与通过数；`git grep` secret 扫描无命中；`package.json` 依赖无新增。
   - 桌面端人工验证（macOS 与 Windows 至少各一次）：导入/选择草稿 → 左聊改稿 → 撤销/重做 → 渲染三主题卡片并确认 PNG 尺寸 1080×1440 → 生成公众号 HTML → 预检阻断外链/敏感词 → 推入草稿箱成功且界面无发布入口。若本会话无法启动 GUI，必须明确标注“运行时视觉证据未采集”。

## 9. Decisions / Risks

- **Draft-First 以“缺失能力”实现**：核心没有 publish 路径，transport 只接收草稿；即使 UI 被篡改也无法走发布。真实平台草稿箱 API 留待后续，桌面在未配置 transport 时明确报错而非假装成功。
- **推送前置预检**：`studio:push-drafts` 内部强制 `runGuardrail`，避免 UI 忘记调用；`studio:guardrail` 仅用于预览。阻断项不返回明细（IpcError 固定文案），UI 先调预检展示 findings。
- **颜色解析在 core**：新增轻量 CSS 变量解析器，使卡片自包含、公众号可内联；`design-tokens.css` 仍是唯一颜色源，避免 renderer/main 出现字面量。
- **PNG 捕获注入化**：Electron offscreen 无法在 headless 测试，故拆为纯编排 `renderCardPagesToPng` + `createElectronCardCapture`，测试用 fake；真实 PNG 需人工视觉验证。
- **撤销栈在主进程**：避免 renderer/core 双份实现；IPC 本地调用延迟可忽略。历史不落盘，跨重启清空。
- **Markdown 子集**：不引入 markdown 库，保证零依赖与确定性；表格/脚注/图片/原始 HTML 明确不支持，后续按需扩展。
- **Guardrail 是启发式预检**：词表与平台上限为保守默认值，不构成法律意见；可后续配置化，但本切片不做 UI 配置。
- **风险**：公众号编辑器可能改写内联样式；需人工粘贴验证。卡片字体依赖系统字体栈，Windows/macOS 字形略有差异，属可接受范围。
