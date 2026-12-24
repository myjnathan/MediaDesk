# Design — v0.3 官方工作台、输出完整性与可重复交付

## 决策与依据

1. **技术路线：嵌入官方 Web 工作台，不再复制页面源码到 MediaDesk 组件树。** 随包 `@deepseek-ai/dsh-web-app`、`dsh-web-frontend` 与 `dsh-client-ui-*` 已是固定版本 0.3.0-rc.4 的完整产品，包含需要的 TSX 源码、样式、WebSocket 协议、会话投影与扩展槽。LobsterAI 参考清单固定提交 `87c83fba...`，只提供主进程 DSH 适配与 bundle，未提供其渲染器源码；因此“前端尽量整页移植”的实现取自 DSH 官方前端和槽位，而不是虚构 LobsterAI 页面或重写一份相似 UI。
2. **隔离启动实验事实。** 使用随包 Node 24.22.3、空 HOME、清除真实凭据、`dsh --profile web --no-open --port 0`，35 秒内输出仅回环的 numeric port 与 43 字符一次性 token；token URL 进入返回 200、建立 1 个 cookie，再访问根路径 200；SIGTERM 后退出 0、临时 HOME 清除。只证明官方 Web 服务与认证入口能隔离启动，不代表整页嵌入、业务工具、第三方弹窗或发布完成。
3. **保留 MediaDesk 宿主。** 左侧产品导航与作品/资料/任务页仍是 MediaDesk；创作主页的整个工作区域由官方 Web 工作台承载。宿主控制窗口、隔离数据目录、启动、退出、健康检查、凭据注入与产品业务桥，不 fork 官方前端。
4. **单会话单内核。** 工作台进程即当前唯一的交互官方运行时；业务工具由同一进程的官方插件加载。禁止保留旧自定义 DshChatService 面板和 Web 工作台并行连通一个模型，避免双写会话、双计费和不同上下文。

## 角色与进程边界

```text
MediaDesk renderer (React shell: nav + workbench slot + MediaDesk dialogs)
  │ narrow IPC: bounds, open integration, close/retry, confirm business action
  ▼
Electron main ── owns ── Provider Vault / account / host grant ledger / data dir
  │  ▲                         │ loopback host bridge, random bearer in memory
  │  │ official WebContentsView │ (never exposed to DOM, URL logs, model or disk)
  ▼  │
Official DSH web process (loopback 127.0.0.1:0, isolated DSH_HOME/data)
  ├─ official web frontend + client UI plugins / official extension slots
  ├─ official agent loop, contexts, sessions, tools, approvals, token meter
  └─ MediaDesk Cordis host plugins → official tools + minimal MediaDesk client extension
```

- 主进程创建专用 Electron session partition（内存态、每次进程树独立），WebContentsView 禁用 Node integration，开启 contextIsolation/sandbox；网络只允许所启动 loopback origin 的页面、WebSocket、必要静态资源与经用户启用的第三方服务。
- 启动日志在 main 内解析，token 仅留内存并仅用于首次导航；导航到干净 origin 后立即丢弃引用。诊断、崩溃报告、renderer、模型上下文、宿主桥、测试证据一律脱敏为 `[REDACTED]`。
- WebContentsView 无自定义 preload 权限，不能调用 MediaDesk IPC。需要产品业务交互时，经官方客户端扩展渲染、走官方同源 RPC 或用户手势到 main 的窄端点，输入逐项校验；不接受任意 URL、任意脚本或通用文件访问。
- 工作台进程禁用模型可调用的原生 shell、文件改写、自改插件和未授权第三方工具；用户从官方弹窗显式启用某项连接器/插件时，配置只影响后续会话，当前工具作用域变化须重新投影且保留审计。不得把官方全功能 UI 误写为模型拥有全部桌面的写权限。

## 整页与弹窗交互

1. “创作”进入工作台全页，显示官方加载、错误、关闭恢复状态；宿主 resize/导航切换时同步原生 view bounds，隐藏时移出可视区域并停止无界重试。
2. MediaDesk 自有模态打开（例如候选详情编辑或退出确认）时先暂停/隐藏原生 view，关闭后恢复；不能出现原生 view 盖住宿主弹窗。
3. 第三方入口统一为一个 `集成与连接` 控件，打开受管模态窗口；至少覆盖官方模型状态、连接器/MCP、Web 搜索、插件、技能、计划任务已有页面。弹窗是官方客户端的受认证窗口，继承同源 cookie 和 locale，独立关闭不影响主会话，不复制控件或保存另一份密钥。
4. 宿主提供原生模态外框、标题、关闭、错误/重试和无障碍语义；其中页面内仍由官方组件负责实际功能。父窗口 Modal 阻止后台误操作；同一时刻只允许一个受管集成弹窗，重开先聚焦/刷新同一入口。
5. 模型配置单一事实源：Vault 保存用户模型 Key，main 生成私有 DSH provider patch；官方模型页展示当前路由和可用元数据。需要编辑主模型凭据时回到 MediaDesk 模型设置；官方弹窗不能悄悄写入另一份 key 或切换主路由。连接器自身的 OAuth/令牌由官方凭据存储保存在隔离 profile，与主模型 Vault 分开且非模型可读。

## 业务 UI 扩展与写边界

- 官方客户端扩展薄层只注册三类视图：`illustration_render` 结果图、业务工具状态/失败可读摘要、候选审阅与待确认动作卡。复用现有业务纯函数/IPC 契约，不 fork 官方聊天、Markdown、代码块、工具轨迹或审批基础组件。
- 待确认写动作仍由 main 的 `HostGrantLedger` 绑定账号、目标、参数摘要、一步动作和短过期。工作台视图只展示 main 返回的安全提案；点击产生带 actionId 的受控确认 IPC，main 重验当前账号和 ledger 后执行。模型文本、网页/OAuth 返回和第三方工具输出都不能签发或确认授权。
- `story_generate`/候选读仍走官方业务插件。审阅扩展通过 main 的候选 RPC 列表/详情/确认，不直接访问 SQLite/文件。`illustration_render` PNG 使用现有限长 data URL 或 main 签发的一次性本地资源读取，不把任意 file URL 交给页面。

## 模型输出完整性

结构化顶层为判别联合，模型不能靠长散文占位：

```text
{ "status": "draft", "title": "...", "body": "...", "tags": [...], "cards": [4 × {title, caption}] }
{ "status": "abstain", "reasonCode": "missing_authorized_sources" | "unsafe_request" | "cannot_comply", "message": "短的可读原因" }
```

- `intent=creative` 只有满足结构和创作约束的 `draft` 能保存；`abstain` 或解析失败返回显式未生成原因，不创建占位。`intent=grounded` 无授权资料时允许 `abstain`，记录为“未生成候选”，不算付费成功候选也不自动重试。未知 status/额外可执行字段拒绝。
- 保留现有 title/body/tags/cards 领域长度与严格类型；兼容读取旧信封，不重写旧候选。模型自然语言中与结构化 status 矛盾时以已校验 status 为准，界面和父模型工具结果都只能报告实际保存/未保存。
- 真实模型评测为显式命令，读取获授权配置但不打印密钥；任务集覆盖创作四页、grounded 缺资料、grounded 有资料、精确结构修复、绘图、普通问答、工具失败恢复。报告记录模型、版本、样本数、通过/失败/拒写/非法 JSON/超时、延迟与可用 token；无密钥时标未运行，不生成假通过。

## 发布与数据清理

- 构建命令优先解析已安装的同版本 `node_modules/electron/dist` 或校验过的 zip 缓存，缺失才显式联网获取；不把一次下载成功当可重复。输出 `release/build-manifest.json`：源版本、DSH/Node/Electron 版本、asar SHA-256、签名类型。ad-hoc 仅属本地候选；Developer ID/公证只在有授权凭据时执行并单独报告。
- 正式数据清理先只读列清单到一个用户确认的文件，再通过按精确 candidate ID 的幂等删除/隔离到回收目录实现；不按标题或时间模糊删除，不把用户真实候选列入清单。验收期间我们创建的候选记录单独标注，未知默认保留。

## G0–G3 就绪与风险

| 门槛 | 已知证据 | 仍缺 / 处理 |
|---|---|---|
| G0 产品 | 真实安装版用户反馈、0.1.130 真实绘图/故事及 token 证据 | 不把工程成功当用户采用；整页体验由独立走查评价 |
| G1 定义 | 本次负责人明确整页、第三方弹窗、先 Spec 后开发；三组行为规格 | 任何范围变化回修订 Spec；不默认启用新权限/付费 |
| G2 设计 | 官方包/源码存在；官方 Web 隔离启动认证实验；现有业务桥/账本 | 官方槽位如何加载 MediaDesk 薄扩展、同源确认 RPC、BrowserWindow modal 同 session、业务插件与 web profile 同进程组合须先做隔离尖刺；失败不进入生产接线 |
| G3 工程 | 当前基线 `3d13ede`，固定 0.3.0-rc.4、验证命令和任务拆分 | 每片先红后绿；旧面板仅在官方功能+业务回归通过后删；不双轨发布 |

主要风险：原生 WebContentsView 与宿主模态层级冲突；认证 URL 泄漏；第三方插件/连接器扩大模型权限；双模型凭据源；官方前端升级导致槽位不稳定；真实模型仍可能结构非法。对应回退：分层封装、在 main 持有凭证、默认拒绝权限、单一 Vault、固定运行时与版本化薄扩展、`abstain` 不落盘。当前安装版 0.1.130 与 git 提交 `3d13ede` 可回退。
