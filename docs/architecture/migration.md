---
created: 2026-12-21
updated: 2026-12-21
---

# P6.9 · 技术验证与迁移

2026-12-21 · 六项决定已确认，分阶段实现。已启动隔离技术验证，进度见[首轮实验证据](../factory/runs/p69-validation.md)。未改客户端、依赖、脚本、CI 或用户数据。决策依据为 [P4](../discovery/definition.md)、[P5](../prd/p5-review.md)、[P6.1–8](README.md) 和[索引 A41–45](sources.md)。本稿不批准开发、删除或发布。

**建议**　保留桌面外壳与经过验证的基础能力，替换以固定图文故事为中心的工作流。首个验证目标是独立安装后用普通模型 API 完成双端创作，能局部改稿、重启重开和核实交付。未取得证据前保留可回到的旧版，避免长期维护两套入口。

## 1 · 盘点与取舍依据

核对远端 main [0268d2c](https://github.com/myjnathan/MediaDesk/commit/0268d2c0844045f26fe94c06590732872871b8e0) 与设计分支 28c8eb4，应用、核心包、构建配置、锁文件、脚本、测试和工作流无差异。执行前重查基线，其他工作树与本机安装包未比对。

对 git 跟踪的 apps、packages 下 TS/TSX 统计含声明和空行，共 152 文件、17,465 行。从 react-main、preload/index、renderer-react/main、构建内嵌 article 四个入口按相对导入静态遍历，含类型和再导出，约 146 个文件可达。余下两个声明文件、四个测试引用入口。另有 44 个 .test.ts 文件。此为粗筛，不能说明所有导出都被使用。未安装本地 Knip，未执行构建。当前证据不支持按百分比删除。

~~~mermaid
flowchart TD
 A[现有代码或依赖] --> B{仍服务已确认行为或历史数据吗}
 B -->|否| C[核对构建、脚本、测试和外部调用]
 C -->|无消费者且可恢复| D[单独删除并重跑组合测试]
 C -->|仍被使用| E[迁移调用方再复查]
 E --> C
 B -->|是| F{现有实现在新约束下通过吗}
 F -->|通过| G[复用并保留回归]
 F -->|证据不足| H[隔离对照实验]
 F -->|不通过| I[只替换失效部分]
 H --> F
 I --> J{新路径和回退都验证过吗}
 J -->|否| K[维持原入口或暂停风险能力]
 J -->|是| E
~~~

## 2 · 保留与改造清单

路径缩写以 [桌面源码](../../apps/desktop/src)、[核心源码](../../packages/core/src) 为根。保留表示优先复用，待验证的部分不能据此放行。

| 模块和现有落点 | 保留 | 重写或收窄 | 先复用的验证依据 |
|---|---|---|---|
| [Electron 入口](../../apps/desktop/src/main/react-main.ts)、electron-shell、preload、ipc-sender-guard | Electron、React、TypeScript、Zustand、构建和 IPC 边界 | 升级受支持版本，分开关窗、退出、停止工作。收窄跨进程能力 | desktop-contract、side-page-policy、打包冒烟 |
| [Studio](../../apps/desktop/src/renderer-react/story/Studio.tsx)、StoryDesk、tab-config、AccountsPane | 设计变量、宠物资源、模型表单、网页与预览组件按行为复用 | 统一左侧对话和右侧创作、资料库、作品、任务。身份管理归头像。排期归任务，保留能力 | P5 原型、Q01、窄窗与重开 |
| [模型与密钥](../../packages/core/src/llm)、vault、vault-bootstrap | 供应商配置、凭据读取和导入兼容 | 能力探测与工具调用统一，区分认证错误和暂时故障。旧密钥不可读时停止对应迁移 | llm-connection、keychain-bootstrap |
| [网页解析](../../apps/desktop/src/main/article.ts)、side-page、creator-search、citation | Readability、来源及导航限制 | 变为受限检索工具，网页内容不得修改指令和权限 | reading-page、story-search、citation |
| [存储](../../packages/core/src/storage)、library-migration、[作品](../../apps/desktop/src/main/works.ts) | SQLite、检索、临时写入校验、旧格式读取 | 从目录清单增加身份、作品、修订、素材关系及不可覆盖的交付记录。文件与数据库分开恢复 | sqlite-storage-driver、library-migration、works-library |
| creator-memory、creator-memory-recall、creator-account | 更正、遗忘和身份分离的语义 | 来源与授权追踪，撤权同步派生索引。资料库原文件不被记忆写回 | creator-memory-accounts、Q07 |
| [creator-tools](../../apps/desktop/src/main/creator-tools.ts)、[story-checkpoint](../../apps/desktop/src/main/story-checkpoint.ts)、schedule | 已有检索、指纹、计划显示和排期样本 | 从内存临时检查点改为持久委托，区分取消、插话、过期结果、重试和重启。调度不与窗口绑定 | story-autonomy、story-checkpoint、schedule、J03–09 |
| mcp-client、handlers-mcp、creator-skills | 配置导入、脱敏、授权和回滚用例 | 传输层与官方 SDK 对照。技能只表达工作方法，安装、调用与外发由执行层检查 | mcp-transport、mcp-permissions、mcp-rollback |
| [story-delivery](../../apps/desktop/src/main/story-delivery.ts)、video-encoder、narration、jianying | 校验、音画素材和已有失败样本 | 文字可独立成品，图卡可变页数，镜头独立时长。随包编码与剪映工程分别验收 | Q02–05、Q08、[历史样片](../factory/runs/11-comparison.md) |
| adapters、session-manager、[xhs-draft](../../apps/desktop/src/main/xhs-draft.ts) | 账号核对、会话边界、提交前记意图 | 区分数据读取和发布权限。替换同名判成功，按动作保存回执，失联只查不重发 | Q06、P01–08、[平台限制](delivery.md) |

## 3 · 删除候选及前置条件

| 优先次序 | 删除对象 | 删除条件与保护措施 |
|---|---|---|
| 先处理 | [release.yml](../../.github/workflows/release.yml) 中归档 dist/packages/dsh-plugin、dist/packages/server 的旧步骤和配套上传 | 当前只有 apps/desktop 与 packages/core，构建只声明 dist/electron-vite。先在空输出目录复现并核对消费者。保留 verify 作业，联动调整 macOS、Windows 和发布的 needs，禁止用空包过关 |
| 入口切换后 | 旧 tab-config 内 workshop/today/schedule 路由及重复导航、旧故事界面专有状态和样式 | 先迁移持久化路由、测试选择器、设置和排期入口。清除仅旧入口引用的部分，不整删 renderer 目录，其 design-tokens.css 仍由构建读取 |
| 行为测试迁移后 | [wantsStory](../../apps/desktop/src/shared/story-intent.ts) 的孤立判断和仅测该函数的旧断言 | 当前只发现测试调用。先从真实入口覆盖只讨论、纯文字创作、修改、禁止生成等情况。保留仍在用的 localReply、wantsReel、offlineRe |
| 兼容期后 | main/index.ts、main/session-capture.ts、mcp-client/index.ts、schedule/index.ts 中无必要的转导出 | 四处有测试引用。仅在没有稳定公开契约且迁移导入更简单时删除。保留必要包入口及两个 .d.ts 文件 |
| 对照通过后 | 自管 MCP 重复传输实现、旧版并行写入器、旧版同名确认分支 | 新实现先通过兼容、权限、中断和回退测试。写入始终只有一个执行方，旧版只读迁移保留到支持期结束 |
| 维护清理 | scripts/ai-loop.py 等历史平台专用入口 | 先核对 AGENTS、自动化和外部调用，完成通用调度等价演练后另行退役。保留历史证据和失败样本 |

不因测试数量、代码行数或文件名删除。每项清理记录生产代码净变化、引入的直接依赖、安装包体积、冷启动耗时和实际减少的维护路径。清理与行为变更分开提交，回退不依赖恢复整仓。

## 4 · GitHub 复用顺序

1. 直接沿用现有 Electron 工具链、SQLite、Readability、Playwright 和 Knip。先用现有测试证明行为，禁止把上游项目整仓纳入客户端。
2. 协议与通用处理优先试 [官方 MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk)、[AI SDK](https://github.com/vercel/ai)、[Sharp](https://github.com/lovell/sharp) 和 [FFmpeg](https://github.com/FFmpeg/FFmpeg)。按能力单独引入。重复结构校验明显时再测 Ajv。锁定版本并记录许可证、原生依赖、离线安装与回退。
3. [LangGraph](https://github.com/langchain-ai/langgraphjs) 只做持久恢复对照，Pi 保留同题对照。Postiz、Mixpost、Symphony 借鉴机制，不默认带入服务端。媒体候选见 [P6.6](production.md)。两种方案均通过时优先维护面小、干净设备可运行的方案。无收益不引新框架。
4. 自有逻辑限于创作意图、身份授权、版本和来源关系、验收、平台目标与回执。通用组件不能自行决定作者已批准或平台已送达。

## 5 · 正式开发前的验证清单

**验证顺序**　T0–T4 先在隔离副本验证最低可行路径，任一关键条件未满足不启动依赖它的正式实现。T5–T8 仅阻挡对应能力放行，可并行研究。表中为验收目标，逐项状态以实验记录为准。验证只用合成资料和测试身份，真实模型、付费与外部写入另按授权。

| 编号与风险 | 最小对照实验 | 必须观察到的结果及失败处置 |
|---|---|---|
| T0 验收失真 | 依 [P6.8](engineering.md) 给正常稿、同名旧稿、缺证据和旧构建回执 | 正常通过、错稿失败、后两项待验。误放即修验收器，暂停自动返修 |
| T1 干净安装与发布 | 当前锁定 Electron 35.7.5。对照受支持版本，在 macOS、Windows 从空目录构建、检查产物清单、指定二进制冒烟，再以正常模式启动 | 不依赖开发机 Node、Homebrew 或外部 Agent。内置 SQLite、凭据读取、网页隔离、退出恢复可用。缺包或退化暂停对应目标，不发布标签 |
| T2 数据升级 | 用旧库副本、百次改稿、长文、重复大视频、移动或缺失的外部目录。对照全量复制和按需归档，注入磁盘满、写入中断、重复迁移 | 核对哈希、修订、账号、旧回执，外部原件零改动，记录增量空间与重开时间。恢复旧版后不丢源数据、不重投，失败只读 |
| T3 自主生产与恢复 | 相同普通模型 API、素材、工具和预算，轻量执行器对照 SDK 或 Pi，恢复困难时再测 LangGraph。执行需检索与禁止联网两题，生成中文卡和英文纯文，局部手改、取消、关窗、完全退出再重启 | 从实际保存位置重开两版，核对来源、调用记录、失效候选和已取消任务。覆盖手改、无故外发或只能靠额外 CLI 完成即淘汰该方案 |
| T4 数据及执行隔离 | 两身份、虚构资料、撤权、外部文件夹、测试 MCP、网页和模拟失焦。故意扩大权限、安装失败、取消、重复恢复 | 无跨身份召回、无越界写入、无失焦误操作、无重复授权。无法提供隔离时关闭该执行方式，保留受控工具 |
| T5 视觉与编码 | 相同项目指定非等长镜头、损坏图片、缺字体、静默和错误字幕。FFmpeg 基线与 HyperFrames 等对照 | 核验手机阅读、成片解码、画面和实听。黑片与缺字被拦，无法随包运行者不做默认。AI 镜头、剪映工程另验 |
| T6 平台交接 | 模拟双端一端正常一端断网，重启、重复点击、同名错图。另在获准后查 X 草稿回读和小红书许可 | 零重复提交、零公开、状态真实。缺许可只本地交接，不能把模拟记为真实 |
| T7 MCP 替换与检索 | 对照现有 stdio、HTTP、SSE、超时取消和配置回滚。独立检查中文短词、专名、纠错、遗忘与多次破例 | 按协议分别保留必要兼容层。召回退化先改索引，不盲目引入向量库 |
| T8 工厂续取和质感 | 断线返修后更换执行者，仅凭记录做 Q01 改稿。依 [Q01–08](../prd/content-quality.md) 对照双语图卡、口播、部分交接失败，每题每版本三次 | 首败、整组复验、独立留样均可追溯。作者未评价就留空。证据混用或无法续取，退回上一自动化等级 |

**判定规则**　每次记录源提交、系统、依赖锁、输入、允许动作、基线与候选、可打开结果、失败原因和回退点。工程、规格、产品分别填通过、失败或待验。没有用户实际采用证据时，首轮采用和再次委托仍待观察。详细边界继承 [执行](harness.md)、[作品](works.md)、[记忆](memory.md)、[工具](tools.md)，不删减对应反例。

## 6 · 切换与回退

1. 冻结现有安装包、数据格式、旧交付回执和失败样本。停止相关写入，使用一致的数据库备份与媒体清单，凭据保留原系统保护，不复制明文。先在隔离副本预演。
2. 新库写独立位置，按旧身份、旧作品 ID 及来源建立稳定映射，未能归属的内容隔离待认领。迁移可重入。外部目录仅保留授权引用，失效不自动扩权。
3. 并行只比较读取与本地结果，禁止双写及重复平台调用。对账通过再原子切换活动版本指针。旧队列默认暂停，未决外部请求先查原回执。
4. 切换失败则保留现场并恢复旧包和兼容快照。切换后若已有新作或新交付，先封存增量和未决记录，无法无损回放则保持只读，禁止直接覆盖或重投。
5. 在真实安装位置重开旧作、完成新作、核实授权与历史回执。恢复演练通过、无旧调用方、支持期结束后再逐项移除旧实现。迁移计划本身不授权清除旧数据。

**当前决定**　先在隔离副本验证 T0–T4，再按证据选择依赖与第一条正式用户故事。未批准大规模开发、切换安装版或清理用户资料。
