# Spec (Gate 1): macOS/Windows 双栏极简桌面壳与外部 MCP 导入面板

- Date: 2026-12-06
- Workstream: `slice-2-macos-win-shell`
- Branch (Actual): `feat/slice-2-macos-win-shell`
- Status: draft（等待人工批准后实现）
- Depends on: `2026-12-06-slice-1-core-and-mcp-hub`、`2026-12-06-electron-desktop-app`
- Gate 0 anchors: `.ai/specs/00-prd-outline.md`（v1.0 左聊右看 + 四标签 + 外部 MCP 导入）、`.ai/specs/01-tech-baseline.md`

## 1. Goal & Non-Goals

**Goal**
1. 将 `apps/desktop/src/renderer/` 从深色单页仪表盘改造为 Gate 0 批准的 **v7 双栏极简壳**：左侧 AI 对话流 + 可折叠后台子代理状态条 + `STYLE.md` 胶囊，右侧「今日 | 工坊 | 排期 | 账号」四标签。
2. 所有 renderer 颜色只消费 `design-tokens.css` 变量（Apple Blue `#0095ff` / `#007aff` + Graphite），**零橙色**；禁止在 `styles.css`、`app.mjs`、`ui-state.mjs`、`index.html` 中出现裸色值或内联样式。
3. 在「工坊」提供 **外部 MCP 导入器**：列出已注册的 Notion / Google Docs MCP 服务器，输入文档 ID 后单向拉取为草稿（pull-only，不回写原文档）。
4. 新增最小 IPC 面，将 UI 接到 `packages/core`：`MediaDeskRuntime.subagents`（`SubagentCoordinator`）、`MediaDeskRuntime` 草稿/简报/快照、`McpClientManager` 与 `StorageDriver`（`style/STYLE.md`）。
5. 保留现有账号同步、二维码登录、简报、License、BYOK LLM、本地 API Key 功能，并把它们收纳到「账号」标签；保持既有安全与额度语义不变。
6. 全部新逻辑可在 **无 Electron 二进制、无显示器、无新增依赖** 的 headless `node --test` 中验证；现有 118 项测试保持全绿，仅按本 Spec 更新通道数量断言与 renderer 静态断言。

**Non-Goals**
- 不实现真实 LLM 对话/流式输出；本切片聊天由本地确定性 `chat-reply` 子代理占位，真实模型接入留待后续。
- 不实现排期后端、日历或定时发布；「排期」标签仅展示草稿/子代理计数与空态说明。
- 不实现 MCP 服务器配置编辑器、自动发现、OAuth 授权或回写 Notion / Google Docs；导入面板只读取已注册服务器。
- 不改动 `packages/core` 任何行为与签名；不改动适配器、`local-api`、`license-server`、`quota-ledger`。
- 不实现左聊右改撤销栈、卡片渲染、合规预检（Slice 3）。
- 不新增运行时或开发依赖；不使用 `enum`、`namespace`、构造函数参数属性等非可擦除 TS 语法。
- 不改打包/签名/自动更新流程；仅调整 renderer 构建产物以支持 ESM 单文件加载。

## 2. UI Contract（DOM 结构与交互）

### 2.1 整体结构
```
body
└── .app-shell（CSS Grid: 左 400–440px | 右 1fr）
    ├── aside#chat-pane
    │   ├── header：品牌 + #billing-status 胶囊
    │   ├── #style-capsule 按钮（aria-expanded）+ #style-editor 折叠编辑器
    │   ├── #subagent-strip（按钮 #btn-subagent-toggle，aria-expanded / aria-controls）
    │   │   └── #subagent-count + #subagent-list
    │   ├── #chat-log（role="log" aria-live="polite"）
    │   └── form#chat-form → #chat-input + #btn-chat-send
    └── main#workspace
        ├── div[role="tablist"]#workspace-tabs
        │   ├── #tab-today      「今日」  → #panel-today
        │   ├── #tab-workshop   「工坊」  → #panel-workshop
        │   ├── #tab-schedule   「排期」  → #panel-schedule
        │   └── #tab-accounts   「账号」  → #panel-accounts
        └── 四个 section[role="tabpanel"]
```

- 标签**顺序固定**为：今日、工坊、排期、账号；默认选中「今日」。每个 tab 带 `role="tab"`、`aria-selected`、`aria-controls`，panel 带 `role="tabpanel"`、`hidden` 切换。
- 左栏窄于 960px 视口时上下堆叠（`grid-template-columns: 1fr`），但不改变 DOM 顺序。

### 2.2 左栏组件
- **STYLE.md 胶囊**：`#style-capsule` 显示 `STYLE.md` 是否存在与首行摘要；点击展开 `#style-editor`（`textarea maxlength=20000`）、`#style-count`、`#btn-style-save`、`#style-status`。保存调用 `style:save`，成功后刷新快照。
- **子代理条**：默认折叠，显示 `运行中 N / 全部 M`；展开后每条包含类型标签、中文状态（排队中/运行中/已完成/失败/已取消）、最后一条进度、`queued|running` 时的取消按钮。`aria-expanded` 与内容可见性同步。
- **聊天**：提交非空消息 → 本地立即追加 user 气泡 → `subagents:start {type:"chat-reply", input:{message}}` → 快照轮询；子代理进入终态后追加 assistant 气泡（成功取 `result.reply`，失败显示稳定错误文案）。空白输入不发送。
- 错误只显示映射后的中文文案，不透传原始异常、Cookie、Token 或 API Key。

### 2.3 右栏标签
- **今日**：日期/问候、最新简报（`#briefing-output`，无则空态）、`#btn-briefing`、额度与快照数量。
- **工坊**：MCP 导入表单（`#mcp-server-select`、`#mcp-document-id`、`#mcp-title`、`#btn-mcp-import`、`#mcp-status`）+ 草稿列表 `#draft-list`。无已注册服务器时 select 禁用并显示「在 mcp-servers.json 注册 Notion / Google Docs」。
- **排期**：`#schedule-empty`、`#schedule-draft-count`、`#schedule-subagent-count`，明确说明排期能力尚未开放，不生成假数据。
- **账号**：保留并重新排版现有交互 `#platform-grid`、`#btn-sync-all`、`#status-line`、`#license-form`、`#llm-form`、`#api-key-list`、`#api-key-create`；安全与错误行为不变。

## 3. IPC Contract

`apps/desktop/src/shared/ipc-contract.ts` 仍是唯一事实来源。在既有 13 个 channel 上新增 5 个，总数 **18**。

### 3.1 新增 Channel

| Channel | 请求 payload | 成功 data | 关键失败码 |
|---|---|---|---|
| `workspace:snapshot` | 无 | `WorkspaceSnapshot` | `INTERNAL_ERROR` |
| `subagents:start` | `{ type: string; input?: unknown }` | `RemoteSubagent` | `INVALID_PAYLOAD`、`UNKNOWN_SUBAGENT`、`INTERNAL_ERROR` |
| `subagents:cancel` | `{ id: string }` | `{ id: string; cancelled: boolean }` | `INVALID_PAYLOAD` |
| `mcp:import-draft` | `{ serverId: string; documentId: string; title?: string }` | `WorkspaceDraft` | `INVALID_PAYLOAD`、`MCP_NOT_CONFIGURED`、`MCP_IMPORT_FAILED` |
| `style:save` | `{ content: string }` | `{ saved: true }` | `INVALID_PAYLOAD` |

新增错误码：`UNKNOWN_SUBAGENT`、`MCP_NOT_CONFIGURED`、`MCP_IMPORT_FAILED`。错误 `message` 保持固定英文摘要，不含秘密。

### 3.2 快照类型
```ts
export interface WorkspaceStyleView {
  exists: boolean;
  content: string; // 不存在时为 ""
}
export interface WorkspaceTodayView {
  latestBriefing: RemoteBriefing | null;
  snapshots: RemotePlatformSnapshot[];
  tier: PlanTier;
  remaining: number;
}
export type WorkspaceDraft = RemoteDraft & {
  sourceDocumentId: string;
  importedAt: string;
  url?: string;
};
export interface WorkspaceSnapshot {
  today: WorkspaceTodayView;
  drafts: WorkspaceDraft[];
  subagents: RemoteSubagent[]; // 运行中记录 + 已持久化记录，按 id 去重，live 优先
  mcpServers: McpServerSummary[]; // 永不含 token/headers/env
  style: WorkspaceStyleView;
}
```

### 3.3 语义
- `workspace:snapshot`：聚合 `runtime.latestBriefing()` / `listSnapshots()` / `listDrafts()` / `listSubagents()`、`runtime.subagents.list()`、`mcp.listServers()`、`storage.readText("style/STYLE.md")`、`ledger.tier/remaining`。缺失的可选依赖一律返回空集合/空字符串，不抛未捕获异常。
- `subagents:start`：`type` 去空白后 1–64 字符；`input` 的 JSON 序列化长度 ≤ 16384。调用 `runtime.startSubagent(type, input)`；未注册类型映射为 `UNKNOWN_SUBAGENT`。
- `subagents:cancel`：调用 `runtime.subagents.cancel(id)`，未知/终态返回 `cancelled:false`，不报错。
- `mcp:import-draft`：`serverId`、`documentId` 非空且 ≤ 256；调用 `runtime.importMcpDraft(...)`；无 runtime/mcp → `MCP_NOT_CONFIGURED`；上游异常 → `MCP_IMPORT_FAILED`（脱敏）。
- `style:save`：`content` 必须是 string 且 ≤ 20000 字符，写入 `storage.writeText("style/STYLE.md", content)`；超限/类型错误 → `INVALID_PAYLOAD`。

## 4. Main / Service Wiring

- `DesktopIpcDependencies` 新增**可选**依赖：`runtime?: MediaDeskRuntime`、`storage?: StorageDriver`、`mcp?: McpClientManager`。既有测试构造的依赖对象无需改动；`createDesktopServices()` 始终注入三者。
- `createDesktopServices()` 额外注册确定性 UI 子代理：
  ```ts
  runtime.subagents.register("chat-reply", async (input) => {
    const message = isRecord(input) && typeof input.message === "string" ? input.message : "";
    return { reply: `收到：${message}` };
  });
  ```
- `launchDesktopApp()` 窗口新增 `minWidth: 960`、`minHeight: 640`；`webPreferences` 四安全标志与本地 renderer 路径保持不变；每个 `IPC_CHANNELS`（18 个）都必须注册 handler。
- Preload **保持不变**：仍只暴露 `window.creatorhub.invoke`，不新增事件订阅；子代理进度通过 `workspace:snapshot` 1s 轮询获取（见 Decisions）。
- 渲染进程启动顺序：加载快照 → 渲染 → 启动轮询；`beforeunload` 清理定时器。轮询失败保留上一份快照并显示「连接中断」状态，不覆盖用户草稿输入。

## 5. File Contracts

| 文件 | 导出 / 职责 |
|---|---|
| `apps/desktop/src/shared/ipc-contract.ts` | 扩展为 18 channel、16 错误码、`WorkspaceSnapshot`/`WorkspaceDraft`/`WorkspaceTodayView`/`WorkspaceStyleView`；零 Electron 依赖。 |
| `apps/desktop/src/main/index.ts` | `DesktopIpcDependencies` 增加可选 `runtime/storage/mcp`；实现 5 个新 handler；注册 `chat-reply`；窗口最小尺寸；错误映射。 |
| `apps/desktop/src/preload/index.ts` | 不改。 |
| `apps/desktop/src/renderer/design-tokens.css` | 扩展 Apple Blue / Graphite / 状态色 / 表面色 / 阴影 token；`color-scheme: light`；禁止橙色。 |
| `apps/desktop/src/renderer/index.html` | 新双栏骨架、四标签、左栏三组件、MCP 导入器、账号设置；CSP 不变；`design-tokens.css` 必须位于 `styles.css` 之前。 |
| `apps/desktop/src/renderer/styles.css` | 双栏布局、卡片/胶囊/标签/对话气泡/子代理条；**只使用 `var(--*)`**，无裸色值、无内联样式。 |
| `apps/desktop/src/renderer/ui-state.mjs` | 纯函数 + 可注入 `document` 的渲染助手：`TABS`、`createUiState`、`setActiveTab`、`toggleSubagents`、`appendChatMessage`、`mergeSnapshot`、`subagentLabel`、`chatReplyFrom`、`createPoller`、`renderTabBar`、`renderSubagentList`；导入时不得触碰 DOM/全局。 |
| `apps/desktop/src/renderer/app.mjs` | 唯一 IPC 入口（`window.creatorhub.invoke`）；DOM 事件、快照轮询、聊天/子代理/STYLE/MCP/账号交互；仅 `textContent`/`createElement`。 |
| `scripts/build-desktop.mjs` | 用 esbuild 将 `renderer/app.mjs`（含 `ui-state.mjs`）打包为 `dist/desktop/renderer/app.mjs`（browser/ESM），再复制 `index.html`/`styles.css`/`design-tokens.css`；避免 `file://` 多模块导入限制。 |
| `scripts/check-erasable.mjs` | 扩展 renderer 颜色门禁：除 `design-tokens.css` 外禁止 `#hex`、`rgb(`、`rgba(`、`hsl(`；扩展禁用橙色集合；校验 token 必需项存在。 |
| `tests/renderer-shell.test.ts` | 新增：静态结构、标签顺序、ARIA、CSP、无内联样式/脚本、通道白名单、design-token 色值、headless fake-DOM 渲染与轮询测试。 |
| `tests/electron-ipc.test.ts` | 更新通道数量 13→18；新增快照/子代理/样式/MCP 导入 handler 组；保留既有安全与额度断言。 |

`ui-state.mjs` 导出契约（实现时保持）：
```js
export const TABS = ["today", "workshop", "schedule", "accounts"];
export function createUiState();            // { activeTab, subagentsCollapsed, styleOpen, messages, snapshot }
export function setActiveTab(state, tab);   // 未知 tab 返回原 state
export function toggleSubagents(state);
export function appendChatMessage(state, msg); // 上限 200 条
export function mergeSnapshot(state, snapshot);
export function subagentLabel(record);      // { typeText, stateText, tone }
export function chatReplyFrom(record);      // 终态 succeeded 返回 result.reply，否则 null
export function createPoller(fetchSnapshot, onSnapshot, timers, intervalMs);
export function renderTabBar(document, state);
export function renderSubagentList(document, records);
```

## 6. Invariants / Security / Cross-Platform

- **颜色红线**：renderer 除 `design-tokens.css` 外不得出现任何裸色值；`design-tokens.css` 必须含 `--brand-blue: #0095ff`、`--brand-blue-strong: #007aff`、`--graphite-*` 系列，且不含橙色（含 `#ff9500`、`#ff9f0a` 等 Apple Orange）。
- **CSP 不变**：`default-src 'self'`、`script-src 'self'`、`style-src 'self'`、`connect-src 'none'`；无内联 `<script>`、无 `style="..."`、无远程 URL/字体。
- **渲染安全**：禁止 `innerHTML`、`outerHTML`、`insertAdjacentHTML`、`eval`、`new Function`、`document.write`；所有动态文本走 `textContent`。
- **秘密红线**：`workspace:snapshot`、错误、日志均不得包含 Cookie、MCP token、LLM Key、License token；`mcpServers` 只含 `McpServerSummary` 字段。
- **核心边界**：renderer 不 import Node/Electron 模块；`packages/core` 不 import Electron；adapters 不 import billing。
- **跨平台**：renderer 不出现 `C:\`、`/Users/`、`~/` 等路径；数据目录继续由 `resolveDataDir()` 按 darwin/win32/Linux 解析；布局在 960px 最小窗口与 Windows 缩放下可用。
- **可测试性**：所有业务判断位于 `ui-state.mjs` 纯函数；Electron 仅存在于 `launchDesktopApp` 函数体；测试不启动 GUI、不联网、不读真实秘密。
- **无静默吞错**：空 `catch {}` 仍被禁；UI 将稳定错误码映射为中文文案，不使用 catch-all 掩盖未知异常（未知码显示通用提示）。

## 7. Acceptance Cases（全部须实际执行并留下命令输出）

1. **Design-token 门禁**
   - `npm run lint` 退出 0；扩展后的 `scripts/check-erasable.mjs` 扫描 renderer 全目录。
   - `design-tokens.css` 含 `--brand-blue: #0095ff`、`--brand-blue-strong: #007aff`、`--graphite-900`…`--graphite-50`；不含任意橙色调。
   - 除 `design-tokens.css` 外，`index.html`/`styles.css`/`app.mjs`/`ui-state.mjs` 均不含 `#hex`、`rgb(`/`rgba(`/`hsl(`；`styles.css` 使用 `var(--brand-blue)` 或 `var(--brand-blue-strong)`。

2. **静态双栏壳**
   - `node --test tests/renderer-shell.test.ts`：
   - `index.html` 同时存在 `#chat-pane` 与 `#workspace`，`.app-shell` 为两栏容器；标签文本顺序严格为 `今日, 工坊, 排期, 账号`，每个 tab/panel 的 ARIA 关联成立。
   - 存在 `#style-capsule`、`#subagent-strip`、`#chat-log`、`#mcp-server-select`、`#mcp-document-id`、`#btn-mcp-import`、`#draft-list`。
   - `design-tokens.css` 链接位于 `styles.css` 之前；CSP 含 `default-src 'self'` 与 `connect-src 'none'`；无内联脚本、无 `style=`、无 `http(s)://`。
   - `app.mjs` 中出现的每个 channel 字面量都在 `IPC_CHANNELS` 内；无 `innerHTML`/`eval(`/`new Function`。

3. **Headless DOM / 状态机**
   - 使用测试内自制的 fake `document`（仅 `createElement/append/textContent`）动态导入 `ui-state.mjs`：
   - `setActiveTab("workshop")` 后 `renderTabBar` 仅该 tab `aria-selected="true"`；未知 tab 不改变状态。
   - `toggleSubagents` 在 `aria-expanded` 与列表 `hidden` 间同步；`renderSubagentList` 对 `running`/`failed`/`succeeded` 输出正确中文状态与类名。
   - `appendChatMessage` 超过 200 条时保留最后 200 条；`chatReplyFrom` 仅对 `succeeded` 返回 `result.reply`。
   - `createPoller` 用 fake timers 触发 N 次、`stop()` 后不再调用，且单次失败不终止后续轮询。

4. **Workspace 快照与 STYLE.md 持久化**
   - 使用临时目录 `FileStorageDriver` + `MediaDeskRuntime`（Memory/File 存储）+ 注入 ledger：
   - `style:save` 后快照 `style.exists === true` 且内容一致；新建 `FileStorageDriver` 重读仍一致（跨重启）。
   - 快照聚合最新简报、快照数量、草稿、子代理、`tier/remaining`；`JSON.stringify(snapshot)` 不含任何注入的 secret。
   - `style:save` 超 20000 字符或非字符串 → `INVALID_PAYLOAD`，原内容不变。

5. **子代理生命周期（IPC）**
   - 在注入 runtime 上注册 `"echo"`/`"chat-reply"`：`subagents:start` 返回含 id 的记录；终态后 `workspace:snapshot.subagents` 可见 `succeeded` 与 `result`。
   - 运行中/排队中 `subagents:cancel` → `cancelled:true` 并进入 `cancelled`；未知 id → `cancelled:false`。
   - 未注册类型 → `UNKNOWN_SUBAGENT`；空 type/超长 type → `INVALID_PAYLOAD`。

6. **外部 MCP 导入（pull-only）**
   - 注入已注册 Notion 服务器的 `McpClientManager`/fake `McpContentSource`：`mcp:import-draft({serverId:"notion", documentId:"page-1", title})` 返回 `source:"notion"` 的草稿，并出现在下一次快照 `drafts` 中。
   - 无 runtime/mcp → `MCP_NOT_CONFIGURED`；空 `documentId` → `INVALID_PAYLOAD`；上游抛含 token 的错误 → `MCP_IMPORT_FAILED` 且响应/日志无 token。
   - 不调用任何写入工具；`McpServerSummary` 不含 `headers/env/vaultKeyId`。

7. **启动器与跨平台**
   - `tests/electron-ipc.test.ts` 的 fake Electron：窗口含 `minWidth:960`、`minHeight:640` 与四个安全标志；`loadFile` 指向 renderer；`ipcMain.handle` 注册恰好 18 个 channel。
   - `resolveDataDir` 的 darwin/win32/override 断言保持通过；renderer 源文件不含 OS 绝对路径。
   - `npm run build` 产出 `dist/desktop/renderer/app.mjs` 且为单文件 ESM（已打包 `ui-state`），`index.html`/两份 CSS 同时存在。

8. **全量门禁**
   - `npm run lint && npm test && npm run build && ./scripts/verify.sh` 全部退出码 0。
   - 报告实际测试数量与通过数；`git grep` secret 扫描无命中；`package.json` 依赖无新增。

## 8. Decisions / Risks

- **轮询而非事件推送**：保持 preload 仅 `invoke`，子代理条通过 1s 快照轮询；实现简单、headless 可测。代价是 1s 延迟与空闲轮询；由 `visibilitychange` 暂停可后续优化。
- **聊天为确定性占位**：`chat-reply` 不接 LLM，只证明「聊天 → SubagentCoordinator → 状态条 → 回复」闭环；真实模型与 `STYLE.md` 注入留待 Slice 3。
- **renderer 打包**：`file://` 下 Chromium 对多文件 ESM 导入有 CORS 限制，故用现有 esbuild 将 `app.mjs` 打成单文件；源文件仍可按模块测试。
- **MCP 无配置编辑器**：本切片只消费已注册服务器；空态给出配置提示，避免把 OAuth/密钥输入塞进 UI。
- **测试替身**：无 jsdom 等新依赖，使用自制 fake `document` 与 fake timers；静态断言继续读取源文件，保证 CSP/无内联样式等不可回归。
- **设计 token 重命名风险**：现有 `design-tokens.css` 变量名（`--bg-chat-pane` 等）保留并扩充，避免一次性大改；`styles.css` 全量重写以清除裸色值。
