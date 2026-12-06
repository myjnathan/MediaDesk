# Tasks: Slice 5 — macOS 原生交互与 v7 视觉精修

- Spec: `./spec.md`
- 规则：每步先写/改失败测试（Red）→ 最小实现转绿（Green）→ 跑命令记录真实输出（Verify）。单任务目标测试通过后再进入下一步；收尾执行 `./scripts/verify.sh`。
- 约定：不新增依赖；不改 IPC channel / 数据模型；仅消费 design tokens；保留全部 DOM ID、ARIA、CSP；无橙色、无裸色值、无空 `catch {}`。

- [x] Task 1: 主进程窗口外壳纯函数
  - Red: 在 `tests/electron-ipc.test.ts` 新增用例：`windowChromeOptions("darwin")` 深等于 `{ backgroundColor:"#f7f8fa", titleBarStyle:"hiddenInset", trafficLightPosition:{x:16,y:18} }`；`windowChromeOptions("win32")`/`("linux")` 仅含 `backgroundColor` 且不含 `titleBarStyle`/`trafficLightPosition`；既有 `SECURE_WEB_PREFERENCES`、`secureWebPreferences`、`launchDesktopApp` 用例保持通过。
  - Green: 在 `apps/desktop/src/main/index.ts` 导出 `WindowChromeOptions` 与 `windowChromeOptions(platform)`；`launchDesktopApp` 改为 `new electron.BrowserWindow({ ...bounds, ...windowChromeOptions(process.platform), webPreferences: secureWebPreferences(preloadPath) })`；不触碰四安全布尔值与 `minWidth/minHeight`。
  - Verify: `node --test tests/electron-ipc.test.ts`；`npm run typecheck`；`npm run lint`。
  - Evidence: `windowChromeOptions enables hidden inset chrome only on darwin` 与 `launchDesktopApp spreads platform chrome` 通过；`tsc --noEmit` 与 lint 退出码 0。

- [x] Task 2: design-tokens 环境渐变与玻璃令牌
  - Red: 在 `tests/renderer-shell.test.ts` 的 design-tokens 用例追加断言：含 `--bg-ambient-sky` 且依次出现 `#d7eafb`/`#e8f1fb`/`#f4efe8`；含 `--glass-pill-bg`、`--glass-pill-border`、`--glass-pill-active`、`--glass-pill-active-shadow`、`--glass-card-bg`、`--traffic-light-gutter`；橙色正则仍无命中；既有 Apple 蓝/石墨/studio 主题断言不变。
  - Green: 在 `apps/desktop/src/renderer/design-tokens.css` 的 `:root` 增补上述 token（颜色仅此文件出现）；保持既有 token 与 `.studio-theme-*` 不变。
  - Verify: `node --test tests/renderer-shell.test.ts`；`node scripts/check-erasable.mjs`。
  - Evidence: `design tokens expose the ambient sky gradient and glass pill tokens` 通过；`check-erasable` 退出码 0。

- [x] Task 3: styles 拖拽区、玻璃胶囊、环境渐变、Bento、双栏、折叠
  - Red: 在 `tests/renderer-shell.test.ts` 新增样式用例：`styles.css` 含 `-webkit-app-region: drag` 与 `no-drag`、`backdrop-filter`、`var(--bg-ambient-sky)`、`.bento-card`、`.settings-disclosure`、workbench 选择器、`.pill-tab[aria-selected="true"]` 与 `cubic-bezier(0.22, 1, 0.36, 1)`；`body[data-platform="darwin"]` 使用 `var(--traffic-light-gutter)`；`#workspace` 背景含 `var(--bg-ambient-sky)`。
  - Green: 在 `styles.css` 实现：`#workspace` 先 `background-color: var(--surface-canvas)` 再 `background-image: var(--bg-ambient-sky)`；`.workspace-tabs` 玻璃胶囊居中；`.pill-tab` 透明默认 + 激活药丸高光与 200ms 过渡；拖拽/`no-drag` 选择器；darwin 头部 74px 留白；`.bento-grid`/`.bento-card` 玻璃卡；`.workbench-grid` 两栏；`.settings-disclosure` 折叠样式；消息气泡 18px 圆角。所有颜色走 `var()`。
  - Verify: `node --test tests/renderer-shell.test.ts`；`node scripts/check-erasable.mjs`；`npm run lint`。
  - Evidence: `styles.css wires drag regions, glass pill, ambient sky, bento and disclosures` 通过；无裸色值；`check-erasable` 退出码 0。

- [x] Task 4: index.html 保留契约下的结构精修
  - Red: 在 `tests/renderer-shell.test.ts` 追加 HTML 用例：4 个 `class="pill-tab"` 且 ID 仍为 `tab-today/workshop/schedule/accounts`；≥3 个 `<details class="settings-disclosure">`（订阅/BYOK/本地 API Key）；排期 ID `schedule-empty`/`schedule-draft-count`/`schedule-subagent-count` 仍存在；工坊 workbench 容器存在；仍无内联 `style=`、无远程 URL、CSP 与 CSS 加载顺序不变、`aria-selected="true"` 唯一。
  - Green: 改 `index.html`：标签按钮加 `class="pill-tab"`；发送键改圆形 `↑`（保留 `id="btn-chat-send"` 与 `type="submit"`）；排期内容包进 `.bento-grid`/`.bento-card`；账号页三段配置各自包 `<details class="settings-disclosure"><summary>…</summary>`；工坊左右两栏包 `.workbench-grid`。仅新增类名/包装，不改 ID、不删 ARIA、不加内联样式。
  - Verify: `node --test tests/renderer-shell.test.ts`。
  - Evidence: `index.html adds pill tabs, bento schedule, workbench and settings disclosures` 通过；ID/ARIA/CSP 全部保留（既有 DOM 契约用例仍绿）；发送键 `↑` 由 `.chat-send` 规则实现圆形（`border-radius: var(--radius-pill)`，36×36）。

- [x] Task 5: app.mjs 平台适配与键盘快捷键
  - Red: 在 `tests/renderer-shell.test.ts` 追加 app 用例：源码含 `document.body.dataset.platform`、`navigator.platform`、`metaKey`、`ctrlKey`、`keydown`、`Escape`、`s` 保存分支；标签切换调用 `setActiveTab`/`renderTabs`/`syncSessionPolling`；`Cmd/Ctrl+S` 仅在 `activeTab === "workshop"` 且有选中草稿时保存；仍无 `innerHTML`/`eval(`/`new Function`/`document.write`/`style.*=`，保留 `beforeunload`/`replyIdentity`/`btn-qr`。
  - Green: 在 `app.mjs` 的 `init()` 首行按 `navigator.platform`（回退 `navigator.userAgent`）设 `document.body.dataset.platform`；新增 `wireShortcuts()` 并接入 `init()`：`(metaKey||ctrlKey)&&!altKey` 的 `1..4` 切标签、工坊 `s` 保存草稿（`preventDefault`）；`#chat-input` `keydown`：`Enter` 提交、`Escape` 清空并 `blur()`。不新增 IPC channel。
  - Verify: `node --test tests/renderer-shell.test.ts`；`npm run lint`。
  - Evidence: `app.mjs detects the platform and wires macOS keyboard shortcuts` 通过；lint 退出码 0；IPC channel 数仍为 26；Enter 提交在 `event.isComposing || keyCode === 229` 时直接返回，避免 IME 组词误发送。

- [x] Task 6: Windows 权限断言兼容
  - Red: 修改 `tests/fixture-recorder.test.ts` 第 122–123 行为 `if (process.platform !== "win32") { assert.equal(stat.mode & 0o777, 0o600); }`；确认去敏、原子写、无 temp 残留断言保持。
  - Green: 无需生产代码；若本机为 win32 则在 Windows 环境运行验证跳过生效，POSIX 环境仍断言 `0o600`。
  - Verify: `node --test tests/fixture-recorder.test.ts`。
  - Evidence: 本机（darwin）`recordFixture writes a deterministic 0o600 file atomically with no temp residue` 通过；Windows CI 预期不再因 NTFS 权限位失败。

- [x] Task 7: 全量门禁与独立复核
  - Gate: `git grep -nE "#(?:[0-9a-fA-F]{3,8})|rgba?\(|hsla?\(" apps/desktop/src/renderer -- ':!design-tokens.css'` 为空；橙色正则无命中；所有既有 DOM ID 仍存在；`SECURE_WEB_PREFERENCES` 未变；无空 `catch {}`。
  - Verify: `./scripts/verify.sh` 退出码 0；记录测试总数、新增用例数、通道数（应仍为 26）。
  - Review: 对照 `spec.md` 逐条走查 6 个验收案例；列出来覆盖风险（真实 macOS 红绿灯像素、Windows 高 DPI 拖拽、`backdrop-filter` 旧版本降级）。
  - Evidence: `ALL VERIFY CHECKS PASSED`；测试总数 240（基线 87 → 90 于三文件，全量 240）、新增用例 6（electron-ipc 2 + renderer-shell 4）、通道数 26。裸 hex/rgb/hsl 门禁与橙色门禁均返回 `(none)`。

## 未覆盖风险
- 真实 macOS 红绿灯像素位置（`trafficLightPosition`）需在打包 App 中目视确认，纯函数测试只覆盖选项值。
- Windows 高 DPI 下的 `-webkit-app-region: drag` 命中区需在实机拖拽验证。
- 旧版 Chromium 若不支持 `backdrop-filter`，玻璃效果降级为半透明纯色（token 仍提供可读底色，不阻断交互）。

## Slice 5.1 — v7 截图回归视觉精修（2026-12-06）

基于 `ui-v5-today.png` / `ui-v5-workshop.png` / `ui-v5-accounts.png` 实机截图对比 Gate 0 v7，做四项纯视觉修整（零 DOM ID/ARIA 改动，零裸色值）：

- [x] Task 8: 左栏对话流
  - 令牌：`design-tokens.css` 新增 `--surface-sidebar: #f7f8fa`；`#chat-pane` 改暖灰底，助手气泡改 `var(--surface-card)`（#ffffff）+ `var(--shadow-card)` 柔影，18px 圆角由既有 `.chat-message` 规则保证。
  - 结构：`#subagent-strip` 移至 `#chat-log` 与 `#chat-form` 之间（仍在 `#chat-pane`，ID/ARIA 保留）；`#chat-context` 与 `.subagent-strip` 收敛为紧凑玻璃条。
  - 空态：`app.mjs` 新增 `renderChatEmptyState()`，`#chat-log` 无消息时渲染欢迎助手气泡（STYLE.md 改写 / MCP Notion-Docs 导入 / 后台子代理三条说明）；`appendBubble()` 首条消息到达即移除空态。
  - Evidence: `styles.css wires drag regions...` 与 `app.mjs binds only allowlisted channels...` 通过；无裸色；空态为运行期 DOM，不污染静态 ID 断言。
- [x] Task 9: 今日页
  - `.today-header`（日期 + 「今日 / 创作简报」居中）、`.today-overview` 磨砂玻璃概览条合并 `#today-quota`/`#today-snapshot-count`、`#briefing-output` 玻璃卡（`line-height: 1.75`）、`#btn-briefing` 升 `btn primary`（Apple Blue）。
  - Evidence: 28 条 renderer 用例全绿；`#today-*`/`#briefing-output`/`#btn-briefing` ID 保留。
- [x] Task 10: 工坊导入栏
  - `#mcp-import-form` 由 `.stack-form` 改为 `.mcp-toolbar`（`grid-template-columns: 1.2fr 1fr 1fr auto; align-items: end`），字段以 `.mcp-field` 包裹；`@media (max-width: 960px)` 回落单列。ID `mcp-*`/`btn-mcp-import` 全保留。
  - Evidence: `index.html contains the left-column, MCP importer...` 与 workbench 断言通过。
- [x] Task 11: 账号页
  - `.platform-card-head` 改纵向堆叠，`.platform-name`/`.platform-id` 加 `white-space: nowrap` + 省略号，slug 作为副标题；`#platform-grid`/`#session-grid` 间隙增至 14px 且玻璃卡与浅灰会话卡区分。
  - Evidence: `accounts panel exposes session status...` 通过；`.platform-*` 无测试依赖文本换行。
- [x] Task 12: 全量门禁
  - `./scripts/verify.sh` → `ALL VERIFY CHECKS PASSED.`（lint 边界 + tsc + 240 测试 + esbuild + secret scan）；`check-erasable` 检查 71 TS + 9 studio + 5 renderer 文件通过；橙色/裸色门禁无命中。
