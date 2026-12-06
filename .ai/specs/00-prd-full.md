# MediaDesk 完整产品需求文档（PRD v2.0 · 成熟开源方案对齐版）

- 版本：v2.0（对应发版号段 `0.1.1xx`，直至真机完全可用后再升正式大版）
- 日期：2026-12-06
- 仓库：`https://github.com/myjnathan/MediaDesk`
- 状态：`Status: approved（2026-12-06 Nathan 评审拍板：1=A, 2=A, 3=A, 4=A；当前开发目标至模块四）`
- 参考工程锚点：[00-prd-outline.md](./00-prd-outline.md) / [01-tech-baseline.md](./01-tech-baseline.md) / [02-macos-ui-v7-reference.md](./02-macos-ui-v7-reference.md)

---

## 0. 行业成熟方案对齐声明（不闭门造车）

本 PRD 拒绝主观臆测设计，核心流程、数据模型与安全机制严格参照以下已验证的成熟开源/商业方案：

| 能力域 | 对标成熟方案 / 开源标杆 | MediaDesk 吸收的关键工程实践 |
| :--- | :--- | :--- |
| **多平台内容同步与草稿箱** | **Wechatsync** (`wechatsync/Wechatsync`) | 复用本地隔离浏览会话（不存密码）、调用官方编辑器 Web API（含小红书 ProseMirror/抖音图文管道）、**严格 Draft-First 只推草稿箱**、单账号串行防风控与显式过期重登提示 |
| **多平台排期与队列模型** | **Postiz** (`gitroomhq/postiz-app`) / **Mixpost** / **Buffer** | 标准化 5 态内容生命周期、可视化周/月日历网格与状态徽章、按平台独立字符/媒体校验；桌面端以本地持久化调度器替代其服务端 Temporal/Redis |
| **微信公众号排版与剪贴板** | **Doocs MD** (`doocs/md`) / **mdnice** | AST -> HTML 后**全量计算内联 `style="..."` 属性**（绕过 `mp.weixin.qq.com` 对外链 CSS 与 `<style>` 的剥离）、`text/html` + `text/plain` 双 MIME 剪贴板写入、图片前置图床/素材托管替换 |
| **小红书 3:4 知识卡片导出** | **md2card** | **1080×1440 px（3:4 竖版）** 固定画布、支持 `@2x` 高清倍率、智能按块密度的自动分页与封面/内页区分、一键导出 PNG 序列或整包 `.zip` |
| **MCP 客户端配置与管理** | **Cherry Studio** / **Cursor** / **Claude Desktop** | 原生兼容通用 **`mcpServers` JSON 一键导入** + Presets 表单；支持 `stdio` / `sse` / `streamableHttp`；`Test Connection` + 动态 `tools/list` 工具开关；Secret 自动剥离入 Vault |
| **跨端手机配对与伴侣 PWA** | **Tailscale Serve / OpenCode Mobile / LocalSend** | 5 分钟高熵**一次性 QR + 6 位配对码**交换受限 Bearer Token（存 IndexedDB）、优先绑定 Tailscale / 私有局域网 IP（绝不默认暴露 `0.0.0.0`）、离线态/断连降级横幅与一键吊销设备 |

---

## 1. 产品定位与商业边界（Open-Core）

- **定位**：独立创作者与自媒体人的 **「本地核心 + 多端协同」AI 创作工作台**（macOS / Windows 桌面主力 + iPhone PWA 伴侣 + DSH Agent 插件）。
- **商业免费红线**：本地数据同步、BYOK 大模型调用、外部 MCP 拉取、`STYLE.md` 左聊右改、卡片/公众号渲染导出、Draft-First 推草稿、`127.0.0.1` 本地 REST/MCP/Webhook **100% 永久开源免费**；Pro 订阅仅用于面向非技术用户的可选托管与云配额便利包。

---

## 2. v0.1.1 现状基线（As-Built Inventory）

| 模块 | 当前已验证（v0.1.1, `bbdbae9`） | 当前待完善细节（v0.2.0 / v0.3.0 范围） |
| :--- | :--- | :--- |
| **桌面 UI & IPC** | Liquid Glass + Gate 0 v7 视觉、26 个 IPC 通道、三端 CI（含 Windows）全绿、240/240 测试 | 缺失工坊一键导出、MCP 绑定 UI、排期真实功能、伴侣服务控制面板、专属 `.icns`/`.ico` 图标 |
| **4 平台真机对接** | `persist:mediadesk-*` 会话捕获状态机、`live-metrics`、4 平台草稿传输、脱敏录制器 `MEDIADESK_RECORD_FIXTURES=1` | 尚未经过真实创作者账号真机抓包校准；图片前置上传通道尚未接通；X 平台仅保留受控接口（缺能力时报 `DRAFT_UNSUPPORTED`） |
| **外部 MCP Hub** | 支持 `stdio` / `http` JSON-RPC 2.0、Notion/Google Docs 预设、严格 Pull-Only | 无可视化管理抽屉、`mcpServers` JSON 粘贴导入、与工具级权限可视化预览 |
| **排期 & 多端协同** | `#panel-schedule` 仅显示本地计数；`packages/server`、`packages/dsh-plugin`、`apps/mobile-ios` 已过单元测试 | 缺真实排期日历引擎与唤醒补偿提醒；缺移动端可用 PWA 界面与 QR 配对；DSH 插件尚未走完真机宿主接入校验 |

---

## 3. 详细功能需求规格（Feature Specifications）

### 模块一：MCP 客户端配置中心（对齐 Cherry Studio / Cursor 模式 · `P0`）

#### 3.1.1 支持接入协议与通用 Schema
1. **传输类型**：完整支持 `stdio`（本地子进程：`command`, `args`, `env`）、`sse`（`url`, `headers`）、`streamableHttp`（`url`, `headers`）。
2. **标准 `mcpServers` JSON 一键导入（零学习成本）**：
   - 直接兼容 Claude Desktop / Cursor / Cherry Studio 广泛使用的标准结构：
     ```json
     {
       "mcpServers": {
         "notion": {
           "type": "streamableHttp",
           "url": "https://mcp.notion.com/mcp",
           "headers": { "Authorization": "Bearer ntn_xxx" }
         },
         "google-docs": {
           "command": "npx",
           "args": ["-y", "@example/gdrive-mcp"],
           "env": { "GOOGLE_OAUTH_TOKEN": "ya29.xxx" }
         }
       }
     }
     ```
3. **预设表单向导（Presets）**：在「工坊 -> 管理 MCP」与「账号 -> 外部数据源」提供 3 个开箱模板：**Notion（Remote HTTP / Official stdio）**、**Google Docs / Drive**、**本地 Markdown 知识库（Filesystem stdio）**。

#### 3.1.2 凭据自动脱敏剥离规则（Security Requirement）
- 用户点击「导入 JSON」或「保存配置」时，主进程强制执行：
  1. 提取 `env` 与 `headers` 中的全部敏感字段（`Authorization`, `*TOKEN*`, `*KEY*`, `*SECRET*`, `*COOKIE*`）；
  2. 原值写入 `LocalCredentialVault`（AES-256-GCM 加密，Vault Key 为 `mcp:<serverId>:<field>`）；
  3. 磁盘 `<dataDir>/mcp-servers.json` 中仅保存引用占位符 `"${vault:mcp:notion:Authorization}"`，**明文 Token 永不落磁盘 JSON、永不回传渲染层**（前端仅见 `已配置 · ntn_***4a`）。

#### 3.1.3 连通性诊断与严格 Pull-Only 工具白名单
- **测试连接（Test Connection）**：点击后执行完整握手 `initialize` -> `tools/list`，UI 在 10 秒超时内返回状态徽章（`已连接 · 发现 N 个只读工具` / `认证失败 (401)` / `进程启动失败 (ENOENT)`，错误文本不回显环境变量）。
- **Pull-Only 强制白名单拦截**：
  - 发现的工具在 UI 列表展示名称与说明；
  - 凡工具名称或描述命中写入/破坏语义（`/^(create|write|update|delete|append|patch|move|archive|share|remove)/i`）者，系统在协议层**默认锁定为 Disabled（禁止调用）**，界面标灰提示「本应用遵循 Pull-Only 原则，已禁用外部写入能力」。

---

### 模块二：工坊渲染与实用导出引擎（对齐 Doocs MD + md2card · `P0`）

#### 3.2.1 微信公众号富文本转换与剪贴板（对标 `doocs/md`）
1. **CSS 全量内联编译器**：
   - 将选中主题（`apple` / `paper` / `ink` 等）的全部样式计算并逐节点写成 HTML 内联属性 `style="..."`（包括段落间距、H1-H3 装饰线、引用块左边框/背景、代码块等宽字体与圆角底色、列表缩进），**完全去除外链 `<link>` 与微信编辑器不支持的 `<style>` 全局块**。
2. **双格式富文本剪贴板写入（「带样式复制到公众号」）**：
   - 调用 Electron 主进程 `clipboard.write({ html: renderedInlineHtml, text: plainMarkdownFallback })`（严格比 `navigator.clipboard` 更稳定支持所有跨平台富文本粘贴）；
   - 状态反馈：提示「已复制公众号排版，请到公众号后台按 Cmd+V / Ctrl+V 粘贴」。
   - **保留原「复制 HTML 源码」按钮**作为极客降级备选。
3. **图片处理策略（显式边界不踩坑）**：
   - 公众号后台禁止局部 `file://` 与未认证外链直接生效。
   - 若用户稿件引用了本地图片路径或无法直接外链的图片：
     - **P0 阶段（诚实前置预警）**：`Guardrail` 预检识别出本地图片 / 非 HTTPS 路径后给出明确 `WARN`（提示「检测到 N 张本地图片，粘贴到公众号后需手动拖入或配置图床」）；
     - **P0/P1 图片上传扩展点**：支持配置用户自有 **图床（S3/R2/阿里云 OSS/腾讯云 COS）** 或通过**已登录微信公众号会话调用 `cgi-bin/filetransfer` / `uploadimg` 接口**自动换取微信 CDN URL（`mmbiz.qpic.cn`）并替换 DOM 中的 `<img src>`。

#### 3.2.2 小红书 3:4 知识卡片批量导出（对标 `md2card`）
1. **画布规格与高清倍率**：
   - 标准单卡画布尺寸锁定为 **1080 × 1440 px（3:4）**，导出设置支持选择 **`1x`（1080×1440）** 或 **`2x`（2160×2880 HD）**；支持首卡（封面样式：大字居中/副标题/角标）与正文续页（左对齐结构化排版 + 右下角页码 `1/4`）区分。
2. **导出能力（Electron Offscreen BrowserWindow 真实落盘）**：
   - **导出 PNG 目录**：弹出系统目录选择器（`dialog.showOpenDialog`），按顺序写入 `01-<slug>.png`, `02-<slug>.png` ... 并提供「在 Finder / 资源管理器中打开」快捷操作；
   - **导出 ZIP 合集**：支持直接输出单文件 `<slug>-cards.zip`，便于多图打包归档或传送至手机端直接发笔记。

---

### 模块三：4 平台真机登录、同步与 Draft-First 入箱（对齐 Wechatsync · `P0`）

#### 3.3.1 真机会话与反风控规则
1. **持久化沙箱隔离**：每个平台使用独立 Electron partition（`persist:mediadesk-<platform>`），严格禁用 `nodeIntegration`，绝不保存用户账号密码，仅复用合法登录后浏览器环境产生的会话 Cookie 与指纹头。
2. **人工接管红线（Human-in-the-Loop）**：
   - 同步数据或推草稿箱之前先执行会话状态预检；
   - 一旦检测到二维码过期、短信验证、滑块或 CAPTCHA，立即中止后续请求，返回 `HUMAN_ACTION_REQUIRED` 并在 UI 显示 `role="alert"` 引导条 + 打开对应登录窗供人工完成；**不执行任何点击/自动滑块脚本，不扣除本地额度**。
3. **防风控限流策略（吸取 Wechatsync 痛点教训）**：
   - 批量「同步全部」或「多平台推草稿」采用**串行队列 + 平台间 800ms~1500ms 抖动间隔**，避免并发轰炸同一用户 IP 触发滑块；单平台失败不阻塞其余平台完成（并在 UI 分平台逐一标出成功/过期/需验证状态）。

#### 3.3.2 4 主平台真机校准范围（v0.2.0）
| 平台 | 实时指标采集字段 | Draft-First 入箱能力（严禁自动群发） | 真机校准依赖 |
| :--- | :--- | :--- | :--- |
| **微信公众号** | 粉丝数、昨日/7日阅读、分享、在看、会话过期检测 (`urlToken`) | 调官方图文草稿接口（自动先转存正文中缺失的外链图片到微信素材库），失败返回明晰中文原因 | 需 1 次真实账号 + `MEDIADESK_RECORD_FIXTURES=1` 对齐页面/接口结构 |
| **小红书** | 粉丝、近 7 日曝光/阅读/收藏/点赞 | 将标题、正文 + 导出的 3:4 PNG 卡片批量上传至创作后台素材并保存为「草稿笔记」（兼容 ProseMirror 结构或明确降级） | 同上，需记录真实上传签名接口与正文限制 |
| **抖音** | 粉丝、近 7 日播放/点赞/评论/分享 | 图文/草稿创建并存入创作中心草稿箱（非视频成片不伪造直发） | 同上 |
| **X (Twitter)** | 粉丝、近期推文展示/互动（通过会话或可选官方 API Key） | **策略待拍板**：由于 X Web GraphQL `queryId` 与加密头频繁变更，无可用能力时显式返回 `DRAFT_UNSUPPORTED` 并提供「一键复制合规短推文 + 跳转发帖页」，或支持配置 X 官方 Developer API v2 Token | 见第 6 节待拍板决策 #2 |

---

### 模块四：「排期」工作台与调度引擎（对齐 Postiz 轻量桌面版 · `P1`）

#### 3.4.1 排期数据模型（本地持久化，零编造假数据）
```ts
export type ScheduleStatus =
  | "draft"             // 未排期本地草稿
  | "scheduled"         // 已设定目标日期与平台，待到点提醒
  | "ready_in_draftbox" // 已推入目标平台官方草稿箱，待人工发布
  | "completed"         // 用户确认已发布归档
  | "attention_needed"; // 预检未通过或平台登录已过期
```
每个 `ScheduleItem` 包含：`id`, `draftId`, `platform`, `plannedAt`（ISO 时间）, `status`, `lastError?`, `remindedAt?`, `guardrailPassed: boolean`。

#### 3.4.2 界面交互与调度器行为
1. **月/周/列表三视图切换**：复用苹果极简 Bento 与磨砂玻璃卡片，每个条目显示平台色标、标题、预设时段与合规/会话健康绿点。
2. **后台调度器与开机补偿（Electron Main）**：
   - 每 60 秒扫描一次 `ScheduleItem` 与用户设定的「每日早报自动同步时段（如 `08:00`）」；
   - **睡眠/关机唤醒补偿**：若电脑在预设时间处于休眠，唤醒开机检测到逾期 24 小时内未触发的条目，立即弹出一次汇总提示「您有 N 条定时创作计划已到时间」，绝不静默遗漏；
   - **安全边界**：到点默认触发 **macOS / Windows 原生系统通知 + 已配对 iPhone 通知**；即使开启「到点自动推入草稿箱」开关，前置也必须满足「Guardrail 无阻断项 + 会话在线」才会存入草稿箱，**永远不自动点击发布按钮**。

---

### 模块五：伴侣服务、QR 配对与 iPhone PWA（对齐 Tailscale / OpenCode Mobile · `P0-P1`）

#### 3.5.1 网络安全与桌面启停控制（`P0`）
1. **三档监听模式**（在「账号 / 伴侣连接」面板切换）：
   - **关闭**（仅 Electron IPC 工作，零开放端口）；
   - **仅本机 (`127.0.0.1:47890`)**（供本机 CLI / DSH 插件调用，默认安全态）；
   - **伴侣模式（Tailscale IP 优先 / 选定局域网网卡 IP）**：**严禁无鉴权绑定 `0.0.0.0`**；若检测到本机存在 Tailscale 接口 (`100.x.y.z` / MagicDNS)，优先高亮推荐；若通过 Tailscale Serve 代理则自动采用 `https://` 解锁完整 PWA 安装与相机扫码权限。
2. **一次性 QR 配对协议（防重放与设备管控）**：
   - 点击「配对新手机」生成 5 分钟有效、单次作废的 `oneTimeToken`，渲染 QR 码（载荷为 `{ "url": "...", "token": "..." }`）及 6 位人工配对码；
   - 手机扫码后向 `POST /api/pair/exchange` 换取 30 天长效 `Bearer Token`（桌面端以 SHA-256 哈希落盘，支持随时对单台设备「断开并吊销」）。

#### 3.5.2 iPhone 伴侣 PWA 核心页面（`P1`，同源兼容 `apps/mobile-ios`）
由 `packages/server` 在受鉴权前缀下托管轻量零依赖静态 PWA（`manifest.json` 设 `display: "standalone"`），打开即适配 iPhone 刘海屏与 Safe Area：
1. **配对页**：支持手机摄像头扫桌面二维码（或手工输入地址 + 6 位码），Token 存浏览器 IndexedDB，右上角常驻连接状态指示灯（绿在线 / 琥珀重连中 / 红离线）。
2. **今日（Mobile）**：查看当日早间简报、4 平台最近一次同步曝光/粉丝摘要（无真机网络不暴露任何 Cookie）。
3. **草稿与卡片审阅**：浏览桌面工坊里的草稿正文与渲染好的 3:4 卡片缩略图；支持**语音/文本发送改稿指令**给桌面端子代理执行（结果实时流回手机预览）；审阅无误后可点击「触发桌面推入官方草稿箱」（仍遵循 Draft-First）或「保存全部卡片到 iPhone 相册」。

---

### 模块六：DSH（DeepSeek Harness）插件端到端接入（`P1`）

- 将 `dist/packages/dsh-plugin`（已含 `manifest.json` 与 `index.mjs`）提供一键自举脚本 `npx mediadesk-dsh-install`（或命令行文档）：
  - 在 DSH 配置指向本机 `packages/server` 地址与本地 Open API Key（仅限 `127.0.0.1`）；
  - 用户可在 DSH 对话框中直接用自然语言调用 `mediadesk_sync`、`mediadesk_import_mcp`、`mediadesk_briefing`、`mediadesk_push_draft` 四大工具，实现「写代码/研究完一条，顺手导入 Notion -> 生成小红书草稿」零切换体验。

---

## 4. 非功能需求与测试验收门槛

| 类别 | 强制指标与门禁 |
| :--- | :--- |
| **安全红线** | 1) Desktop `webPreferences` 4 项安全标志恒定；<br>2) 严禁在 `packages/core` 引入 `electron`，严禁在 `adapters/*` 引入 `billing`；<br>3) 所有错误/日志/Recorder 输出进行 Cookie/Token/邮箱/手机号正交脱敏测试；<br>4) 局域网伴侣接口必须逐路由校验作用域，拒绝访问 Vault 原文接口。 |
| **跨平台构建** | 零原生 C++ Node 插件依赖；macOS (`arm64/x64 .dmg/.zip`)、Windows (`x64 Setup/Portable .exe`)、Ubuntu (`verify.sh`) 三端 CI 全绿才允许发版。 |
| **UX 稳定性** | 中文 IME 输入法组合态不误发送；样式全部源自 `design-tokens.css`（禁橙色/禁硬编码裸色）；长操作必须有可见加载态与可取消路径。 |

---

## 5. 分期路线图（v0.2.0 -> v1.0）

- **Stage A · v0.2.0（Slice 6 + 真机校准）：桌面创作全闭环**
  - Slice 6（可按本 PRD 审批后直接用 Loop 完成）：MCP 图形化绑定 + `mcpServers` JSON 导入、公众号富文本剪贴板 (`clipboard.write`) + 小红书 1080×1440 PNG 批量导出/ZIP、伴侣服务开关与 5 分钟 QR 配对 API/弹窗。
  - 真机校准：Nathan 实际用 `v0.2.0` 跑通抖音/小红书/公众号真机登录与 `MEDIADESK_RECORD_FIXTURES=1`，修正字段映射。
- **Stage B · v0.3.0（Slice 7 + Slice 8）：多端协同与排期激活**
  - Slice 7：「排期」真实 `ScheduleStore` 日历界面 + 开机补偿定时提醒 + 左聊右改上下文选区直连。
  - Slice 8：iPhone 伴侣端 PWA 完整交付 + DSH 宿主端到端联调验收。
- **Stage C · v1.0（Slice 9）：公开分发与 Phase 2 扩展**
  - 品牌 `.icns/.ico` 图标与双端代码签名支持、按需开启 Phase 2（微信视频号、少数派、人人都是产品经理、优设）、Open-Core 托管选项完善。

---

## 6. 已定稿产品决策（2026-12-06 Nathan 拍板确认）

1. **X 平台定位 -> 选 A**：保留真机统计采集；草稿导出采用 **「一键复制合规推文 + 打开 X 发帖页」**（零封号风险、不依赖高价 X API）。
2. **微信公众号/小红书图片上传方案 -> 选 A**：优先支持 **「已登录会话自动调用平台素材接口传图（对标 Wechatsync）」+ 预检警告未解析本地图**；图床（S3/OSS/七牛）在后续阶段扩展。
3. **iPhone 伴侣端优先载体 -> 选 A**：由 `packages/server` 同源托管 **iPhone PWA**（Safari 添加至主屏幕 + 5 分钟 QR 配对即用）；后续如有上架需求再补 Native SwiftUI。
4. **排期到点策略 -> 选 A**：到点仅触发 **「macOS/Windows 系统通知 + 伴侣手机端提醒」**，由用户手动点击确认推入草稿箱，绝不静默自动执行或公开群发。
5. **发版版本号规范**：真机彻底可用前全部采用 **`0.1.1xx`**（如 `0.1.101`、`0.1.102`），保持 SemVer 与 macOS/Windows 安装包构建兼容。
