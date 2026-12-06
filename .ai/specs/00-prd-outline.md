# Gate 0: 产品需求大纲（PRD Outline）— MediaDesk

- Date: 2026-12-06
- Repository: `https://github.com/myjnathan/MediaDesk`
- Status: approved (Gate 0 已通过；2026-12-06 扩展为多端统一核心架构 + 外部 MCP 接入)

## 1. 产品定位与多端矩阵
- **定位**：一核多端的 AI 原生自媒体工作台，底层核心与开放协议高度解耦，方便桌面、移动端与插件生态复用。
- **目标载体（一核多端）**：
  - **macOS 桌面端**（Electron 主力体验，极简双栏）
  - **Windows 桌面端**（同源 Electron + 跨平台路径/存储驱动）
  - **iPhone (iOS) 客户端**（轻量移动端，通过配对 Token 安全连接本机/自托管核心服务，看简报、触发子代理、审阅草稿）
  - **DSH 插件（DeepSeek Harness Plugin）**（标准 DSH 插件适配层，直接在 DSH 内复用 MediaDesk 全套能力）
- **核心商业哲学（Open-Core / 便利增值）**：本地核心、开放 REST/MCP 接口、外部 MCP 接入、BYOK 大模型全部免费；仅面向不想配环境的用户提供可选省心托管包。

## 2. v1.0 核心功能范围
- **首批真机打通 4 平台**：**X、抖音、小红书、微信公众号**（Phase 2 保留视频号、人人都是产品经理、少数派、优设契约）。
- **外部 MCP 文案源接入（MCP Client Hub）**：
  - 原生作为 **MCP Client** 接入 **Notion MCP、Google Docs MCP、本地笔记/文件系统 MCP** 等外部服务；
  - 支持在「工坊」与左侧对话中直接拉取 Notion / Google Docs 文案作为源稿，并在简报或发布完成后回写归档。
- **五大产品闭环**：
  1. **左聊右看 + 并发子代理**：左栏对话流 + 折叠子代理状态条，右栏「今日 | 工坊 | 排期 | 账号」。
  2. **默认推入草稿箱（Draft-First）**：公众号/小红书/抖音默认只推官方草稿箱，不自动盲发。
  3. **Markdown → 成品渲染器**：小红书 3:4 卡片 PNG + 公众号主题排版。
  4. **左聊右改 + 撤销栈**。
  5. **个人风格记忆（`STYLE.md`）+ 发布前合规预检子代理**。
