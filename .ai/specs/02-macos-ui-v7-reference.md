# MediaDesk · UI 视觉精修与 macOS 原生交互基准（Gate 0 v7 + macOS Sequoia / Tahoe Liquid Glass）

本文件作为 `slice-5-macos-ui-polish` 的唯一视觉与交互对齐基准，综合：
1. Gate 0 批准原型 `mediadesk-desktop-v7.html`；
2. GitHub Electron + macOS 开源最佳实践（`titleBarStyle: 'hiddenInset'`、`trafficLightPosition`、`-webkit-app-region: drag / no-drag`、`backdrop-filter` Liquid Glass 胶囊分段控制器、键盘快捷键与原生折叠面板）。

## 1. 窗口外壳与跨平台兼容（`apps/desktop/src/main/index.ts`）
- macOS（`process.platform === "darwin"`）：
  - `titleBarStyle: "hiddenInset"`
  - `trafficLightPosition: { x: 16, y: 18 }`
  - `backgroundColor: "#f7f8fa"`
- Windows/Linux：保持标准系统边框，渲染端通过 `body[data-platform="darwin"]` 或 `navigator.platform` 适配顶部左留白（`74px` 避让红绿灯）与快捷键显示（`⌘` vs `Ctrl`）。
- 严格保留 `SECURE_WEB_PREFERENCES` 四个安全布尔值，不破坏 `tests/electron-ipc.test.ts`。

## 2. 顶部拖拽区与 Liquid Glass 分段胶囊栏
- 左侧 `#chat-pane` 顶部与右侧 `#workspace` 顶部工具条设 `-webkit-app-region: drag;`；所有按钮、标签、输入框设 `-webkit-app-region: no-drag;`。
- 顶部居中胶囊分段控制器（`#workspace-tabs`）：
  - 磨砂玻璃胶囊：`background: var(--glass-pill-bg)`（如 `rgba(255, 255, 255, 0.74)`），`backdrop-filter: blur(18px) saturate(1.4)`，`border: 1px solid var(--glass-pill-border)`，`border-radius: var(--radius-pill)`，`box-shadow: var(--shadow-pill)`。
  - 激活态 `.pill-tab[aria-selected="true"]`：柔白/冰蓝高光药丸（`var(--glass-pill-active)`）、微投影、平滑过渡（`200ms cubic-bezier(0.22, 1, 0.36, 1)`）。

## 3. 左右分栏与环境渐变（`design-tokens.css` + `styles.css`）
- **左栏（对话流与工作代理）**：`clamp(340px, 40vw, 440px)`，浅暖灰极简侧栏 `#f7f8fa`（token 化），顶部紧凑品牌头（圆形 M 徽标 + `MediaDesk` + 额度状态胶囊 + `STYLE.md` 按钮），气泡消息采用 `18px` 圆角白卡与柔和阴影，底部可折叠 `⚡ 后台子代理` 抽屉 + macOS iMessage 风格胶囊输入框（圆角边框 + 圆形发送键 `↑`）。
- **右栏（主视口）**：
  - 精确对齐 v7 的**天蓝到暖奶杏环境渐变**：
    `--bg-ambient-sky: linear-gradient(180deg, #d7eafb 0%, #e8f1fb 46%, #f4efe8 100%);`
  - **今日页（`#panel-today`）**：居中精致简报头（时间/日期 + 「早间简报」）、半透明玻璃额度/快照概览条、圆角 `18px` 轻质感主简报卡、Apple Blue 主操作按钮（`#0095ff` / `#007aff`）。
  - **工坊页（`#panel-workshop`）**：上方紧凑磨砂导入栏（MCP 选择/文档 ID/导入），下方双栏工作区——左：Markdown 草稿列表 + 编辑器（`⌘Z` / `⇧⌘Z` 与保存/撤销/重做）；右：卡片 3:4 预览与公众号渲染 + 底部合规预检与 Draft-First 推草稿栏。
  - **排期页（`#panel-schedule`）**：居中 Bento 玻璃状态卡片组，展示本地草稿统计与子代理就绪状态，不编造假日程。
  - **账号页（`#panel-accounts`）**：Bento 2 列卡片网格展示各平台登录/会话状态；Subscription / BYOK LLM / Local API Key 默认以 macOS 原生折叠分组（`<details class="settings-disclosure">`）收纳，不破坏首页极简视觉。

## 4. macOS 原生交互细节
- 键盘快捷键（`app.mjs`）：
  - `Meta+1`..`Meta+4`（非 macOS 兼容 `Ctrl+1`..`4`）：切换 `今日 / 工坊 / 排期 / 账号`
  - 左侧 `#chat-input` 支持 `Enter` 发送、`Esc` 清空/失焦
  - 工坊 `#draft-editor` 支持 `Meta+S` / `Ctrl+S` 保存
- 严格保留原有全部 DOM ID、ARIA 角色、Strict CSP 与 0 橙色设计规范，所有新颜色必须定义在 `design-tokens.css` 中，并通过 `check-erasable.mjs`。
- 顺带修复 `tests/fixture-recorder.test.ts` 第 122–123 行 `0o600` 权限断言在 Windows NTFS（`process.platform === "win32"`）上的兼容判断，使 GitHub `verify-windows` 通过。
