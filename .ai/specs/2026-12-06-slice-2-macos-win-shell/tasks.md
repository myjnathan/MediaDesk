# Tasks (Gate 1): macOS/Windows 双栏极简桌面壳与外部 MCP 导入面板

- Spec: `./spec.md`
- Rule: 每步严格 **RED（先写失败测试）→ GREEN（最小实现）→ VERIFY（该文件测试 + `npm run lint`）**；同一时刻只推进一个任务。
- Rule: 不新增依赖；TS 仅用可擦除语法；renderer 仅 `textContent`/`createElement`；不联网、不启动 GUI、不读真实 secret。
- Rule: 业务逻辑放 `ui-state.mjs` 纯函数；Electron 仅在 `launchDesktopApp` 函数体；renderer 不 import Node/Electron。

- [x] Task 0: 记录基线
  - RED: 无（确认现状）。
  - GREEN: 记录 `npm test`、`npm run lint`、`npm run build` 当前通过数与耗时；确认现有 118 项测试、renderer 深色旧 UI 与未使用的 `design-tokens.css`。
  - VERIFY: `npm test && npm run lint && npm run build` 退出码 0；把实际数字写入本任务完成记录。

- [x] Task 1: 扩展共享 IPC 契约（18 channel / 16 错误码 / 快照类型）
  - RED: 在 `tests/electron-ipc.test.ts` 将通道数量断言改为 18，并新增：`workspace:snapshot`、`subagents:start`、`subagents:cancel`、`mcp:import-draft`、`style:save` 存在；`isIpcChannel` 拒绝未知值；`WorkspaceSnapshot` 形状可判别。
  - GREEN: 修改 `apps/desktop/src/shared/ipc-contract.ts`：新增 channel 联合、`UNKNOWN_SUBAGENT`/`MCP_NOT_CONFIGURED`/`MCP_IMPORT_FAILED`、`WorkspaceSnapshot`/`WorkspaceTodayView`/`WorkspaceDraft`/`WorkspaceStyleView`、请求 payload 类型；仅 type-only 依赖 `packages/core`。
  - VERIFY: `node --test tests/electron-ipc.test.ts`。

- [x] Task 2: Workspace 快照 handler（runtime + storage + mcp 聚合）
  - RED: 同文件新增：注入临时 `FileStorageDriver` + `MediaDeskRuntime` + fake `McpClientManager`（或真实 manager 注册 fake 服务器），调用 `workspace:snapshot` 得到 `today/drafts/subagents/mcpServers/style`；缺省可选依赖时返回空集合不抛错；结果 JSON 不含注入 secret。
  - GREEN: `DesktopIpcDependencies` 增加可选 `runtime/storage/mcp`；实现 snapshot handler：合并 `runtime.subagents.list()` 与 `runtime.listSubagents()`（按 id 去重，live 优先），读 `style/STYLE.md`，`ledger` 提供 `tier/remaining`；异常统一 `INTERNAL_ERROR`。
  - VERIFY: `node --test tests/electron-ipc.test.ts`。

- [x] Task 3: 子代理 start/cancel handler
  - RED: 同文件新增：注册 `"echo"` 后 `subagents:start` 返回 id/type/state；`await done` 后快照含 `succeeded` 与 `result`；排队/运行中取消 → `cancelled:true`，未知 id → `cancelled:false`；未注册类型 → `UNKNOWN_SUBAGENT`；空/超长 type、非对象 payload → `INVALID_PAYLOAD`。
  - GREEN: 实现两个 handler，调用 `runtime.startSubagent` / `runtime.subagents.cancel`；`input` JSON 长度 ≤ 16384；错误映射稳定。
  - VERIFY: `node --test tests/electron-ipc.test.ts`。

- [x] Task 4: STYLE.md 胶囊存储 handler
  - RED: 同文件新增：`style:save` 写入后用新 `FileStorageDriver` 重读 `style/STYLE.md` 一致；`workspace:snapshot.style` 反映 `exists/content`；空字符串合法、20000 字符合法、20001 字符与非字符串 → `INVALID_PAYLOAD` 且原内容不变。
  - GREEN: 实现 `style:save`：校验类型/长度 → `storage.writeText("style/STYLE.md", content)`；无 storage → `INTERNAL_ERROR`。
  - VERIFY: `node --test tests/electron-ipc.test.ts`。

- [x] Task 5: 外部 MCP 导入 handler
  - RED: 同文件新增：注册 Notion 预设服务器 + fake 内容源，`mcp:import-draft` 返回 `source:"notion"` 草稿并进入后续快照 `drafts`；无 runtime/mcp → `MCP_NOT_CONFIGURED`；空 serverId/documentId、超长 → `INVALID_PAYLOAD`；上游错误含 token → `MCP_IMPORT_FAILED` 且响应无 token；`mcpServers` 不含 headers/env/vaultKeyId。
  - GREEN: 实现 handler 调用 `runtime.importMcpDraft({serverId, documentId, title?})`；错误脱敏；快照只返回 `McpServerSummary`。
  - VERIFY: `node --test tests/electron-ipc.test.ts`。

- [x] Task 6: 主进程 UI 子代理与窗口参数
  - RED: 同文件新增：`createDesktopServices()` 后 `chat-reply` 已注册（可用 `subagents:start` 驱动并得到 `收到：…`）；fake Electron 窗口选项含 `minWidth:960`、`minHeight:640` 与四个安全标志；18 个 channel 均有 handler。
  - GREEN: `createDesktopServices` 注册确定性 `chat-reply`；`launchDesktopApp` 增加最小尺寸；保持 preload 与 renderer 路径逻辑不变。
  - VERIFY: `node --test tests/electron-ipc.test.ts`。

- [x] Task 7: 扩展 design tokens 与颜色门禁
  - RED: 新增 `tests/renderer-shell.test.ts` 断言：`design-tokens.css` 含 `--brand-blue: #0095ff`、`--brand-blue-strong: #007aff`、`--graphite-900`…`--graphite-50`；无橙色；除 tokens 外 renderer 文件无 `#hex`/`rgb(`/`rgba(`/`hsl(`。先让 `scripts/check-erasable.mjs` 对新规则报失败。
  - GREEN: 扩充 `design-tokens.css`（Apple Blue、Graphite 六级、表面/文字/状态/阴影 token，`color-scheme: light`）；扩展 `scripts/check-erasable.mjs` 的 renderer 扫描与禁用橙色集合；保留既有 .ts 边界/Anti-Slop 检查。
  - VERIFY: `node scripts/check-erasable.mjs`；`node --test tests/renderer-shell.test.ts`（仅 token 组通过）。

- [x] Task 8: 双栏 HTML 骨架与静态契约
  - RED: 同文件新增：`#chat-pane` + `#workspace`、`.app-shell` 两栏、标签顺序 `今日/工坊/排期/账号`、tab/panel ARIA、`#style-capsule`/`#subagent-strip`/`#chat-log`/MCP 导入器/`#draft-list`、`design-tokens.css` 先于 `styles.css`、CSP、无内联脚本/样式、无远程 URL；账号标签保留既有 ids。
  - GREEN: 重写 `index.html` 为新骨架（不接逻辑）；`styles.css` 先给出最小两栏布局占位（只用 token 变量）。
  - VERIFY: `node --test tests/renderer-shell.test.ts`。

- [x] Task 9: `ui-state.mjs` 纯函数与 headless DOM 助手
  - RED: 同文件新增：动态导入 `../apps/desktop/src/renderer/ui-state.mjs`；用 fake `document` 测 `setActiveTab`/`renderTabBar`、`toggleSubagents`、`renderSubagentList` 中文状态、`appendChatMessage` 200 上限、`chatReplyFrom`、`createPoller`（fake timers，单次失败继续、stop 后停止）。
  - GREEN: 新建 `ui-state.mjs`：实现 Spec §5 全部导出；模块顶层零 DOM/全局访问；渲染助手只接收注入的 `document`，只用 `textContent`/`className`/`append`。
  - VERIFY: `node --test tests/renderer-shell.test.ts`。

- [x] Task 10: `app.mjs` 接线（聊天 / 子代理 / STYLE / MCP / 四标签 / 账号）
  - RED: 同文件新增静态断言：channel 字面量 ⊆ `IPC_CHANNELS`，包含 `workspace:snapshot`、`subagents:start/cancel`、`mcp:import-draft`、`style:save` 以及既有账号交互；无 `innerHTML`/`eval`/`new Function`/`style.` 写入；`beforeunload` 清理轮询。
  - GREEN: 重写 `app.mjs`：启动加载快照并渲染；1s 轮询（`createPoller`）；标签切换；子代理条折叠/取消；聊天提交→`chat-reply`→终态追加回复；STYLE 展开/保存/字数；MCP 服务器下拉/导入/草稿列表；账号区保留同步/QR/简报/License/BYOK/API Key 逻辑；所有错误走稳定中文映射。
  - VERIFY: `node --test tests/renderer-shell.test.ts && node --test tests/electron-ipc.test.ts`。

- [x] Task 11: renderer 构建为单文件 ESM
  - RED: 新增/扩展构建断言：`npm run build` 后 `dist/desktop/renderer/app.mjs` 存在、包含 `ui-state` 逻辑（单文件）、`index.html`/`styles.css`/`design-tokens.css` 存在；构建不复制源码 `ui-state.mjs` 为运行时依赖。
  - GREEN: 修改 `scripts/build-desktop.mjs`：esbuild 打包 `renderer/app.mjs`（bundle、format=esm、platform=browser、target=chrome120）到 `dist/desktop/renderer/app.mjs`，再复制三份静态资产。
  - VERIFY: `npm run build`；检查产物路径与 `index.html` 引用一致。

- [x] Task 12: 全量门禁、视觉证据与独立复核
  - RED: 无。
  - GREEN: 对照 Spec §7 逐条执行；真实启动 Electron（`npm run build` 后）检查双栏布局、四标签、子代理条、STYLE 胶囊、MCP 空态/导入流程；Windows 缩放与 960px 最小宽度下无溢出。
  - VERIFY: `npm run lint && npm test && npm run build && ./scripts/verify.sh` 全部退出码 0；报告实际测试数量；确认 secret 扫描无命中、无新增依赖；在全新只读上下文做 Gate 1.5 Anti-Slop Review。

## Completion Evidence（实现后填写）

- `npm run lint`：退出码 0；`Checked 50 TypeScript files and 5 renderer files with boundary + Anti-Slop rules.`
- `npm test`：退出码 0；146 项测试全部通过（0 fail，约 1.1s）。基线为 118 项，本切片新增 28 项（`electron-ipc` 新用例 + `renderer-shell` 新用例，含 cycle-2 修复的 4 项）。
- `npm run build`：退出码 0；`Built dist/desktop and dist/packages cleanly.`；`dist/desktop/renderer/` 仅含打包后的 `app.mjs`（含内联 `ui-state` 逻辑）+ `app.mjs.map` + `index.html` / `styles.css` / `design-tokens.css`，不再复制源码 `ui-state.mjs`。
- `./scripts/verify.sh`：5 步全部通过，`ALL VERIFY CHECKS PASSED.`；secret 扫描无命中；未新增依赖。
- 视觉证据（macOS / Windows 或缩放）：**本会话未采集**。实现按 tasks 规则以 headless 方式完成，未启动 Electron GUI，因此双栏布局、四标签、子代理条、STYLE 胶囊、MCP 导入空态/流程的运行时视觉确认仍需人工在 macOS 与 Windows（含 960px 最小宽度）执行一次。
- Gate 1.5 复核结论：独立只读复核完成 —— 核心边界、secret、renderer token/CSP、依赖/可擦除语法、IPC allowlist 均无违规。两轮修复：(1) 启动时持久化的 `chat-reply` 会重放孤儿回复气泡；(2) **blocker**：`SubagentCoordinator` id 每次进程重启从 `sub_1` 重新计数，原按裸 id 去重会让新会话同 id 的回复被历史记录吞掉。现改为 `replyIdentity(createdAt|id)` 复合身份（`ui-state.mjs` 导出，`app.mjs` 的 seed 与 sync 共用），历史终态仅抑制旧记录，新会话同 id 不同 `createdAt` 正常出气泡；新增单测断言同一 id 跨会话身份不同。修复后全量 142/142 通过，lint、build、`./scripts/verify.sh` 全过。遗留 minor/nit 未改：`app.mjs` 与 `ui-state.mjs` 的子代理列表渲染重复；`renderTabBar` 导出未用；快照返回子代理原始 `input/error`（当前仅注册 `chat-reply`，不可达）。

### Cycle-2 复核修复

- **Blocker**：`app.mjs` 的 `mcpOptionsKey` 改为 `null` 哨兵，空 MCP 列表首次渲染即执行 `renderMcpServerSelect`，禁用 `#mcp-server-select` 并显示「在 mcp-servers.json 注册 Notion / Google Docs」。新增 DOM 测试覆盖空列表首次渲染、缓存跳过与非空列表切换。
- `createDesktopServices()` 读取 dataDir 下可选 `mcp-servers.json`，逐条安全校验后注册到 `McpClientManager`；缺省/损坏 JSON/非法条目均跳过并输出不含秘密的警告；快照仍只含 `McpServerSummary`。
- `createPoller` 增加 in-flight 防重入（重叠 tick 跳过）与可选 `onError`；轮询失败由新增 `#connection-status` 显示「连接中断，正在重试…」，恢复后自动清除。
- STYLE.md 输入新增 `styleDirty` 保护，未保存编辑不会被后台快照刷新覆盖；保存成功后解除。
- 新增 4 项测试；`./scripts/verify.sh` 全过，146/146 通过。
