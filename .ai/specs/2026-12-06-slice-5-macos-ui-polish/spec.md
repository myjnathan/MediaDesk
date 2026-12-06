# Spec (Gate 1): Slice 5 — macOS 原生交互与 v7 视觉精修

- Date: 2026-12-06
- Workstream: `slice-5-macos-ui-polish`
- Branch (Actual): `feat/slice-5-macos-ui-polish`
- Status: draft（Gate 1 待批准）
- Depends on: `2026-12-06-slice-2-macos-win-shell`、`2026-12-06-slice-3-card-renderer-and-guardrail`、`2026-12-06-slice-4-live-adapters-batch1`
- Gate 0 anchors: `.ai/specs/02-macos-ui-v7-reference.md`（唯一视觉/交互基准）、`.ai/specs/00-prd-outline.md`、`.ai/specs/01-tech-baseline.md`

## 1. Goal & Non-Goals

**Goal**
1. `apps/desktop/src/main/index.ts` 为 macOS 提供原生窗口外壳：`titleBarStyle: "hiddenInset"`、`trafficLightPosition: { x: 16, y: 18 }`、`backgroundColor: "#f7f8fa"`；Windows/Linux 保持标准系统边框。逻辑抽成可测纯函数，`SECURE_WEB_PREFERENCES` 四布尔值不变。
2. 渲染端顶部拖拽区：左栏头部与右栏胶囊栏 `-webkit-app-region: drag`；所有可交互控件 `no-drag`；macOS 左栏头部避让红绿灯（74px）。
3. Liquid Glass 居中胶囊分段控制器（今日 | 工坊 | 排期 | 账号）：磨砂玻璃底、`backdrop-filter: blur(18px) saturate(1.4)`、激活态柔白/冰蓝药丸与 200ms 缓动过渡。
4. 右视口 v7 天蓝→暖奶杏环境渐变（`#d7eafb → #e8f1fb → #f4efe8`）；今日简报、工坊双栏工作区、排期 Bento 卡片、账号 Bento 网格各自精修。
5. 账号页 Subscription / BYOK LLM / Local API Key 默认收纳进原生 `<details class="settings-disclosure">` 折叠组，保持极简首屏。
6. macOS 键盘交互：`Cmd+1..4`（非 macOS 为 `Ctrl+1..4`）切换标签；工坊 `Cmd+S`/`Ctrl+S` 保存草稿；聊天输入 `Enter` 发送、`Esc` 清空并失焦。
7. 修复 `tests/fixture-recorder.test.ts` 的 `0o600` 断言在 Windows NTFS（`process.platform === "win32"`）上的兼容，使 `verify-windows` 通过。

**Non-Goals**
- 不改动任何 IPC channel、数据模型、billing/quota/license、MCP 传输、Draft-First 发布语义（`autoPublish` 恒 `false`）。
- 不新增运行时/开发依赖；不引入动画库、CSS-in-JS、UI 框架。
- 不删除或改名任何现有 DOM ID、ARIA 角色/属性；标签顺序与文案仍为「今日/工坊/排期/账号」。
- 不放宽 Strict CSP（`default-src 'self'` 等）；不引入内联 `<style>`/`style=`/远程 URL。
- 不实现暗色模式、Windows 自定义无边框标题栏、窗口控制按钮自绘。
- 不改动 `packages/core`、`apps/mobile-ios`、`apps/server`、`apps/license-server`。
- 不改动 `ui-state.mjs` 的纯函数契约（仅可能新增只读的快捷键常量）。

## 2. Architecture & Boundaries

```
main/index.ts
  └─ windowChromeOptions(platform)  // 纯函数：darwin 返回 hiddenInset+trafficLight+backgroundColor
       └─ new BrowserWindow({ ...bounds, ...chrome, webPreferences: secureWebPreferences(preload) })
renderer (CSP 'self', 仅消费 tokens)
  ├─ app.mjs: navigator 检测 → body[data-platform="darwin"|"win32"|"linux"]
  │            keydown(Meta/Ctrl+1..4, Meta/Ctrl+S, Esc) + Enter 提交
  ├─ index.html: 保留全部 ID/ARIA；新增 pill-tab 类、Bento 包装、<details> 折叠组
  ├─ design-tokens.css: 环境渐变 / 玻璃胶囊 / 阴影 / 间距（唯一颜色来源）
  └─ styles.css: 拖拽区、玻璃胶囊、Bento、双栏、details 样式（全部 var()）
tests/
  ├─ electron-ipc.test.ts: windowChromeOptions 跨平台断言 + 安全偏好不变
  ├─ renderer-shell.test.ts: 令牌/拖拽/胶囊/Bento/details/快捷键静态断言
  └─ fixture-recorder.test.ts: win32 跳过 POSIX 权限断言
```

- **颜色来源唯一**：`design-tokens.css` 之外（`index.html`/`styles.css`/`app.mjs`/`ui-state.mjs`）不得出现任何 hex、`rgb()`/`hsl()` 字面量（`check-erasable.mjs` + `renderer-shell.test.ts` 双重校验）。
- **平台检测只在渲染端**：`navigator.platform`（回退 `navigator.userAgent`）判定，禁止在 renderer 引入 `node:` 或 `require`。
- **主进程窗口选项可测**：跨平台行为经纯函数 `windowChromeOptions()` 断言，避免依赖宿主 `process.platform` 分支不可测。

## 3. Invariants（全部现有测试必须保持绿色）

- 保留 `SECURE_WEB_PREFERENCES = { contextIsolation:true, nodeIntegration:false, sandbox:true, webSecurity:true }`。
- `index.html` 保留：CSP meta、`design-tokens.css` 先于 `styles.css`、`<script type="module" src="app.mjs">`、无内联脚本/无 `style=`、无远程 URL。
- 标签：4 个 `role="tab"`，顺序/文案固定，`aria-selected="true"` 恰好 1 个，`panel-today` 默认不隐藏，其余 3 个 `hidden`。
- 全部既有 ID（billing/style/subagent/chat/briefing/mcp/draft/editor/studio/guardrail/push/schedule/platform/session/license/llm/apikey 等）保留且功能接线不变。
- `app.mjs` 禁止 `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`eval(`/`new Function`/`document.write`/`style.*=` 写入；保留 `beforeunload` 清理、`replyIdentity`、`btn-qr`。
- 0 橙色：`#ff9500|#ff9f0a|#ff8c00|#f97316|#ea580c|#d94e28` 禁止出现。
- 无空 `catch {}`、无 `enum`/`namespace`/构造函数参数属性、相对 TS 导入带 `.ts`。

## 4. File Contracts

| 文件 | 导出 / 职责 |
|---|---|
| `apps/desktop/src/main/index.ts`（修改） | 新增 `export interface WindowChromeOptions`、`export function windowChromeOptions(platform: string): WindowChromeOptions`；`launchDesktopApp` 用 `{ ...bounds, ...windowChromeOptions(process.platform), webPreferences: secureWebPreferences(preloadPath) }` 构造 `BrowserWindow`。`SECURE_WEB_PREFERENCES` 不变。 |
| `apps/desktop/src/renderer/design-tokens.css`（修改） | 新增 token：`--bg-ambient-sky`（`linear-gradient(180deg,#d7eafb 0%,#e8f1fb 46%,#f4efe8 100%)`）、`--glass-pill-bg`、`--glass-pill-border`、`--glass-pill-active`、`--glass-pill-active-fg`、`--glass-pill-active-shadow`、`--glass-card-bg`、`--glass-card-border`、`--traffic-light-gutter: 74px`。保留既有全部 token 与 3 套 studio 主题。 |
| `apps/desktop/src/renderer/styles.css`（修改） | 环境渐变背景（`background-color: var(--surface-canvas); background-image: var(--bg-ambient-sky)`）；`.workspace-tabs` 玻璃胶囊 + 居中；`.pill-tab[aria-selected="true"]` 药丸高光与 `transition: 200ms cubic-bezier(0.22,1,0.36,1)`；拖拽区 `-webkit-app-region: drag` 与控件 `no-drag`；`body[data-platform="darwin"] .chat-header { padding-left: var(--traffic-light-gutter) }`；`.bento-grid`/`.bento-card`；`#panel-workshop` 两栏 `.workbench-grid`；`.settings-disclosure` 折叠样式；消息气泡 18px 圆角。 |
| `apps/desktop/src/renderer/index.html`（修改） | 4 个标签按钮加 `class="pill-tab"`（ID 不变）；聊天发送键改圆形 `↑`（保留 `id="btn-chat-send"` 与 type=submit）；排期内容包进 Bento 卡片（保留 `schedule-*` ID）；账号页 Subscription/BYOK/Local API Key 各自包进 `<details class="settings-disclosure"><summary>…</summary>`（保留内部 ID/表单）；工坊编辑器与预览区包进两栏 workbench 容器。CSP/无内联样式不变。 |
| `apps/desktop/src/renderer/app.mjs`（修改） | `init()` 首行设置 `document.body.dataset.platform = isMac ? "darwin" : (isWindows ? "win32" : "linux")`；新增 `wireShortcuts()`：`keydown` 处理 `(metaKey||ctrlKey) && !altKey` 的 `1..4` 切标签、工坊 `s` 保存（`preventDefault`）；`#chat-input` `keydown`：`Enter` 提交、`Escape` 清空并 `blur()`。不新增 IPC channel。 |
| `tests/electron-ipc.test.ts`（修改） | 新增断言：`windowChromeOptions("darwin")` 深等于 `{ titleBarStyle:"hiddenInset", trafficLightPosition:{x:16,y:18}, backgroundColor:"#f7f8fa" }`；`windowChromeOptions("win32"|"linux")` 不含 `titleBarStyle`/`trafficLightPosition` 且含 `backgroundColor`；`secureWebPreferences` 断言不变。 |
| `tests/renderer-shell.test.ts`（修改） | 新增静态断言：design-tokens 含环境渐变三停靠点与玻璃胶囊 token；styles 含 `-webkit-app-region: drag`/`no-drag`、`backdrop-filter`、`var(--bg-ambient-sky)`、`.bento`、`.settings-disclosure`、workbench；index.html 含 4 个 `pill-tab`、≥3 个 `settings-disclosure` 且 `<details>`；app.mjs 含 `dataset.platform`、`metaKey`、`ctrlKey`、`keydown`、`Escape`、保存逻辑；橙色与裸色断言仍通过。 |
| `tests/fixture-recorder.test.ts`（修改） | 第 122–123 行权限断言改为 `if (process.platform !== "win32") { assert.equal(stat.mode & 0o777, 0o600); }`，保留其余断言。 |

### 4.1 主进程纯函数

```ts
export interface WindowChromeOptions {
  backgroundColor: string;
  titleBarStyle?: "hiddenInset";
  trafficLightPosition?: { x: number; y: number };
}
export function windowChromeOptions(platform: string): WindowChromeOptions {
  if (platform === "darwin") {
    return { backgroundColor: "#f7f8fa", titleBarStyle: "hiddenInset", trafficLightPosition: { x: 16, y: 18 } };
  }
  return { backgroundColor: "#f7f8fa" };
}
```

- `backgroundColor` 为窗口底色（非 CSS），与 v7 `#f7f8fa` 一致；不参与渲染端颜色门禁。
- Windows/Linux 不新增任何窗口选项，保持标准系统边框。

### 4.2 渲染端令牌（设计值，最终以 token 名引用）

| token | 值 | 用途 |
|---|---|---|
| `--bg-ambient-sky` | `linear-gradient(180deg, #d7eafb 0%, #e8f1fb 46%, #f4efe8 100%)` | 右视口环境渐变 |
| `--glass-pill-bg` | `rgba(255, 255, 255, 0.74)` | 胶囊栏磨砂底 |
| `--glass-pill-border` | `rgba(255, 255, 255, 0.55)` | 胶囊栏描边 |
| `--glass-pill-active` | `rgba(255, 255, 255, 0.92)` | 激活药丸高光 |
| `--glass-pill-active-fg` | `var(--graphite-900)` | 激活文字色 |
| `--glass-pill-active-shadow` | `0 4px 14px rgba(0, 122, 255, 0.18)` | 激活微投影 |
| `--glass-card-bg` | `rgba(255, 255, 255, 0.66)` | Bento/简报玻璃卡 |
| `--glass-card-border` | `rgba(255, 255, 255, 0.6)` | 玻璃卡描边 |
| `--traffic-light-gutter` | `74px` | macOS 红绿灯避让 |

## 5. 交互细节

- **拖拽**：`.chat-header`、`#workspace-tabs` 设 `-webkit-app-region: drag`；`button, input, textarea, select, a, [role="tab"], .btn` 设 `no-drag`。
- **胶囊激活**：仅 `.pill-tab[aria-selected="true"]` 显示药丸底与投影；其余透明；`transition: background-color 200ms cubic-bezier(0.22,1,0.36,1), box-shadow 200ms cubic-bezier(0.22,1,0.36,1)`。
- **快捷键优先级**：统一在 `keydown` 中判定，标签切换复用现有 `setActiveTab + renderTabs + syncSessionPolling`；`Cmd/Ctrl+S` 仅在工坊且有选中草稿时保存，否则不拦截。
- **聊天**：`Enter` 走现有 `chat-form` 提交；`Escape` 清空 `#chat-input` 并 `blur()`，不发送。
- **折叠组**：`<details>` 默认闭合（无 `open` 属性），`summary` 提供可见标题与 `:focus-visible` 轮廓；展开后内部表单/按钮行为不变。

## 6. Acceptance Cases（均须实际执行）

1. **窗口外壳**：`node --test tests/electron-ipc.test.ts` 断言 `windowChromeOptions("darwin")` 深等于 `{ backgroundColor:"#f7f8fa", titleBarStyle:"hiddenInset", trafficLightPosition:{x:16,y:18} }`；`win32`/`linux` 无 `titleBarStyle`/`trafficLightPosition`；`SECURE_WEB_PREFERENCES` 与 `secureWebPreferences` 断言不变。
2. **令牌与颜色门禁**：`node --test tests/renderer-shell.test.ts` 断言 design-tokens 含 `--bg-ambient-sky` 三停靠点（`#d7eafb`/`#e8f1fb`/`#f4efe8`）与玻璃胶囊 token；`styles.css` 含 `-webkit-app-region: drag`/`no-drag`、`backdrop-filter`、`var(--bg-ambient-sky)`；`index.html`/`styles.css`/`app.mjs`/`ui-state.mjs` 无裸色值；橙色正则无命中；`node scripts/check-erasable.mjs` 退出 0。
3. **DOM 契约保持**：同一测试断言 4 标签顺序/文案/`aria-selected` 唯一、CSP 与本地资源顺序、全部既有 ID 存在；新增断言含 4 个 `pill-tab`、≥3 个 `<details class="settings-disclosure">`、Bento/workbench 选择器存在，且无内联 `style=`、无远程 URL。
4. **快捷键与平台适配**：`node --test tests/renderer-shell.test.ts` 静态断言 `app.mjs` 含 `document.body.dataset.platform`、`metaKey`/`ctrlKey`、`keydown`、`Escape`、`Cmd/Ctrl+S` 保存分支；标签切换调用 `setActiveTab`/`renderTabs`/`syncSessionPolling`；无禁用 DOM API。
5. **Windows 兼容**：`node --test tests/fixture-recorder.test.ts` 在 `process.platform === "win32"` 时跳过 `stat.mode & 0o777` 断言且其余（去敏、原子写、无 temp 残留）仍通过；POSIX 平台保留 `0o600` 断言。
6. **全量门禁**：`./scripts/verify.sh` 退出码 0（lint 边界 + typecheck + 全量 `npm test` + `npm run build` + secret scan），记录测试总数与新增用例数。

## 7. Decisions / Risks

- **窗口选项提取为纯函数**：避免 `process.platform` 分支在 CI 不可测；`launchDesktopApp` 仅在 darwin 注入原生 chrome，其他平台完全等价于现状。
- **颜色全 token 化**：v7 新增的天蓝/奶杏/玻璃色全部落入 `design-tokens.css`；`check-erasable.mjs` 与 `renderer-shell.test.ts` 双重拦截裸色。奶杏 `#f4efe8` 不在禁用橙色集合内，安全。
- **DOM 只增不改**：新类名（`pill-tab`）、包装层（bento/workbench）、`<details>` 仅包裹既有元素，ID 与事件接线保持，降低回归风险。
- **`ai-loop`/CI 差异**：Windows NTFS 无 POSIX 权限位，故仅在非 win32 断言 `0o600`；文件内容去敏与原子性断言全平台保留。
- **拖拽区副作用**：`no-drag` 必须覆盖所有可交互控件，否则输入/按钮点击会被拖拽吞掉；以选择器集中声明并加静态断言。
