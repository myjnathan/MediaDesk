# North Star & Architecture Constitution — MediaDesk (creatorhub-desktop)

- Date: 2026-12-06
- Primary Stack: TypeScript (Node 24 erasable syntax) + Electron (`apps/desktop`) + `electron-vite` + React 19 + Zustand (Route A) + Pi Agent SDK (`@mariozechner/pi-agent-core` + `@mariozechner/pi-ai`) + `packages/{core,server,dsh-plugin}` + `apps/mobile-ios`
- Versioning Rule: 保持 `0.1.1xx` 直至创作者核心链路在真机实测完全可用后，方可升入 `0.2.0`
- Status: approved (2026-12-06 Nathan 确认「按 Harness 持续进行」；Workers 只读此文件)
- Change Policy: **Coding Workers 只读此文件。** 只有人类明确调整产品或技术边界时才修订。

## 1. Product Thesis & Non-Goals
- **目标用户与核心痛点**：独立创作者与自媒体人的「本地核心 + 多端协同」AI 创作工作台。解决素材分散、AI 改稿脱节、多平台排版导出繁琐、频繁扫码重登与多端协作割裂。
- **唯一核心闭环**：外部 MCP（Notion / Google Docs / Obsidian）只读拉稿 → `STYLE.md` 左聊右改带真实 Diff 与合规 Guardrail → 一键公众号内联排版 / 小红书 3:4 卡片导出 → 串行 Draft-First 推入多平台官方草稿箱 + 排期唤醒 + iPhone PWA 远程审阅。
- **商业免费红线（Open-Core）**：本地数据同步、BYOK 大模型调用、外部 MCP 拉取、工坊编辑导出、Draft-First 推草稿、`127.0.0.1` 本地 API **100% 永久免费，无付费锁**。
- **明确非目标（Out of Scope）**：
  - 严禁未经人工二次确认的全自动群发/自动点击发布按钮（严格 Draft-First）；
  - 严禁破解或绕过平台 CAPTCHA/滑块（遇到即停，弹窗交还人工）；
  - 外部 MCP 严格 Pull-Only（禁止反向修改 Notion/Docs 原文）；
  - 严禁无鉴权将伴侣 HTTP 服务绑定到 `0.0.0.0`。

## 2. System Architecture & Hard Boundaries
- **分层架构**：
  - `packages/core/*`：跨平台核心引擎（Vault / MCP / Studio / Schedule / Serial Queue / Subagents），**严禁依赖 `electron`**。
  - `apps/desktop/src/main/{ipc,services,drivers}/*`：Electron 主进程按域拆分为 `<= 350` 行模块（IPC 路由与系统服务分离）。
  - `apps/desktop/src/renderer/*`（Route A 目标）：`electron-vite` + React 19 + TypeScript + Zustand；全部视觉令牌收敛于 `design-tokens.css`（Apple Blue & Graphite 液体玻璃极简美学，禁用橙色，遵循 `stringers` Craft Floor **禁止嵌套卡片、统一矢量图标、严守对比度与 CJK 排版**）。
  - `packages/server/*` + `apps/mobile-ios/*`：伴侣 HTTP/PWA 网关，与桌面端共享 React/Zustand 领域类型与状态契约。
- **数据演进阈值**：草稿/历史超过 `1,000` 条或上线全文搜索时，使用 Node 24 内置 `node:sqlite`（`DatabaseSync`）替换纯 JSON 文件存储。
- **代码体积红线**：单源码文件 `<= 400` 行；单测试文件 `<= 500` 行；存量遗留文件受 `.ai/loc-baseline.json` 只降不增棘轮约束，待 `GC-001..FE-002` 拆完后删除棘轮。

## 3. Verified OSS Benchmarks (Adopt-First Registry)
| Domain | Reference Repo (License) | Adopted Patterns / Files |
| :--- | :--- | :--- |
| 内嵌 Agent 底座与多模型统一层（BYOK 多提供商 + 工具循环 + 会话管理） | `badlogic/pi-mono` (`@mariozechner/pi-agent-core`, `@mariozechner/pi-ai`, MIT) | `Agent`, `AgentTool` (TypeBox), `completeSimple` / `streamSimple`, unified OpenAI / Anthropic / Google / DeepSeek / Ollama transport |
| 桌面工程骨架 / Keychain 3s 熔断 / 四合一 MCP 粘贴 / Mobile QR 配对 / DSH 自动发现 | `stablyai/orca` (MIT) | `src/shared/bot-tool-paste.ts`, `src/main/macos-keychain/generic-password.ts`, `src/main/server/serve-pairing-output.ts`, `src/main/dsh/dsh-acp-launch-spec.ts`, `electron-vite` + React + `oxlint`/`knip` |
| UI 风格与工艺底线（macOS 桌面 & iPhone PWA） | `komako-workshop/stringers` (Open Source) | `skills/stringers/references/{design,craft-floor,mobile-stacks}.md`（禁嵌套卡片、单一视觉令牌源、矢量图标一致性、CJK 字距/行高、iOS Safe Area） |
| 微信公众号同步 & 多平台驱动 | `wechatsync/Wechatsync` (MIT) | `v2` `weixin.ts`、`sspai.ts`、`woshipm.ts` |
| 小红书 / 抖音 / X 页内会话执行 | `jackwener/OpenCLI` (MIT) | `clis/{douyin,xiaohongshu,twitter}/*` |
| 公众号内联排版 & 3:4 卡片分页 | `doocs/md`, `md2card` | CSS 内联编译、双 MIME 剪贴板、3:4 分页导出 |
| Muse 程序化 PBR 3D 伴侣手办渲染（bundled into `renderer-react`） | `mrdoob/three.js` (MIT) | `three` + `RoomEnvironment` softbox 照明、程序化 PBR 材质、弹簧驱动的 3D 伴侣手办（Muse） |

## 4. Release Milestones & Hard Exit Gates
- **`0.1.103`（架构 GC + Route-A React 底座 + 真实 E2E 门禁）**：存量超限文件归零，移除 `.ai/loc-baseline.json`；`electron-vite` + React/Zustand 完整承接现有 4 大面板并保持功能 100% 对等；`oxlint` + `knip` + Playwright Electron E2E 全绿。
- **`0.1.1xx-live`（真机 Dogfooding 校准）**：BYOK 多轮对话与段落 Diff、外部 Notion/Docs MCP 真连接拉稿、微信/小红书/抖音真机登录与 `MEDIADESK_RECORD_FIXTURES=1` 校准样本、排期提醒休眠补偿全部真机实测打勾。
- **`0.2.0`（桌面个人生产力正式可用的 Open-Core 版）**：上述真机清单 + `node:sqlite` 迁移 + macOS/Windows 打包安装包实测全部通过。
- **`0.3.0`（多端协同矩阵）**：伴侣服务 Tailscale/QR 配对 + iPhone PWA（共享组件与 Craft Floor）+ DSH 宿主真实联调通过。
- **`v1.0.0`（公开发布）**：专属 `.icns`/`.ico` 品牌图标、Apple 公证 + Windows 代码签名流水线、Phase-2 平台驱动（少数派/优设/产品经理/视频号）上线。
