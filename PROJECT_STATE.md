---
schema: pai-project-state/v1
project: "Alca · 海雀"
owner: "Nathan"
phase: build
lifecycle: active
updated: 2027-01-02
next_review: 2027-01-09
approved_baseline: 743042b0d8c801c48072da098e8f0256999fa92d
pai_revision: "8082347e53c852face53f1864a8d4672a4eaeeff"
acceptance_level: local_artifact
next_action: "M42–M46 五个里程碑均已完成独立 G4 本地产物验收并合入 origin/main（最新 M46 实现 3beb2e6d1b）。下一步执行已排期的 L1/L2 连续流程核验 + 独立 Computer Use 跨功能交互专项验收（msg_ebb97e62b0fa），覆盖单功能 A、A→B→A、切项目、返回、取消重试及 M42–M46 已记录的 UI/UX 观察项。"
---

# Alca · 海雀 项目状态

## 当前 M46

[持续委托与反馈复盘实测](specs/046-delegated-cycle/verification.md) · 候选 `3beb2e6d1b`（隔离包 `/Volumes/Lenovo PS10/Alca-Work/builds/m46-3beb2e6d1b/Alca.app`，`app.asar` SHA-256 `e1b040067349c183aa666f67ae51897ab2cff5c428a3742ac90e58cf1ae942cd`）已完成原子持久化委托队列（`userData/cycle-queues/`、去重、3D 静图停点、预算耗尽停机、重试上限、崩溃恢复与取消/撤权永久墓碑零副作用）、按账号四类记忆严格隔离与敏感拦截、授权反馈导入（仅播放量标未知、观察与推断分离、整批撤回）及全套回归（后端 65/65、host `tsc`、client `tsrs`、2× `--maxWorkers=4` 与 `--maxWorkers=1` 全量 75 文件 825 项全绿），验收等级 `local_artifact`（`product` 为 `NOT_VERIFIED`）。[T085–088](specs/046-delegated-cycle/tasks.md) 均已核验勾选。已记录 `观察` 9 列表格在窄栏竖排过密（MAJOR UX 观察）。`/Applications/Alca.app` 仍为 M41.1 未覆盖。

## 历史 M45

[一份事实多平台独立交付实测](specs/045-multi-platform/verification.md) · 候选 `61b14866bb`（隔离包 `/Volumes/Lenovo PS10/Alca-Work/builds/m45-61b14866bb/Alca.app`，`app.asar` SHA-256 `d32912652300973a95858a5f8f6f345dbcd2451195dbae70bdb7b0b5989f4b04`）已完成不可变事实母版与哈希、七端诚实支持层级矩阵（`platformReceived: false`）、多账号过期与改稿隔离、`stale` 失效与仅重试受影响项、账号不匹配与 X 280 码点拒绝、真实参数化 `16:9`/`9:16` 批量变体 MP4 渲染与取消（`314ms`）、`overflow360=false`、重启恢复及全套回归（后端 57/57、host `tsc`、client `tsrs`、2× `--maxWorkers=4` 与 `--maxWorkers=1` 全量 73 文件 806 项全绿），验收等级 `local_artifact`（`product` 为 `NOT_VERIFIED`，止于发布前）。[T081–084](specs/045-multi-platform/tasks.md) 均已核验勾选。`/Applications/Alca.app` 仍为 M41.1 未覆盖。

## 历史 M44

[专业软件接管与续剪实测](specs/044-pro-handoff/verification.md) · 候选 `f1c928c8de`（隔离包 `/Volumes/Lenovo PS10/Alca-Work/builds/m44-f1c928c8de/Alca.app`，`app.asar` SHA-256 `424fc74fce0e05d7693eef327b01785888dd26e66616596850a551d24a98b6b9`）已完成真实本机探测（Blender 5.3.1 `CYCLES_METAL` 与 `BLENDER_EEVEE` 可用、剪映/PS 未安装 T042 诚实阻塞）、开源许可登记（`Cash-OneTake` `PolyForm-Noncommercial-1.0.0` 严禁并入）、非破坏工作副本续剪与双候选冲突保留（`14.96s/15.00s`、`12.48s/12.52s`）、Blender 5.3.1 `METAL` 单帧 RGBA 定妆门禁（`3763ms`/`4935ms`、`.blend` 保存、出框反例必拒、取消 `358ms`）、三层夹心代码剪辑预检与绿幕去色溢合成（`16:9`/`9:16`）及全套回归（后端 53/53、host `tsc`、client `tsrs`、2× `--maxWorkers=4` 与 `--maxWorkers=1` 全量 71 文件 787 项全绿），验收等级 `local_artifact`（`product` 为 `NOT_VERIFIED`）。[T077–080](specs/044-pro-handoff/tasks.md) 均已核验勾选。`/Applications/Alca.app` 仍为 M41.1 未覆盖。

## 历史 M43

[广播节目制作实测](specs/043-radio-program/verification.md) · 候选 `ee34bc1cf1`（隔离包 `/Volumes/Lenovo PS10/Alca-Work/builds/m43-ee34bc1cf1/Alca.app`，`app.asar` SHA-256 `75bfc6f9b237043b603217b0e5383c13a9c911e255d74d7ba123b5003602a68d`）已完成真实 M42 中文素材四轨混音、缺主持分件标注、否定更正风险审计、轨锁保护、参考风格提取、三套盲听预览、48kHz 24-bit WAV（`-14.3` / `-14.0 LUFS`，`-1.5 dBTP`）/ 192k MP3（`-14.7` / `-14.2 LUFS`，`-1.8 dBTP`）、引擎与独立 `ebur128` 一致、削波/22050Hz 反例必拒、频谱 PNG、取消清理与重启恢复，以及工程全套回归（后端 45/45、host `tsc`、client `tsrs`、2× `--maxWorkers=4` 与 `--maxWorkers=1` 全量 69 文件 764 项全绿），验收等级 `local_artifact`（`product` 为 `NOT_VERIFIED`，不声称电台播出认证）。[T073–076](specs/043-radio-program/tasks.md) 均已核验勾选。自然停顿抽吸提示与界面小项观察已记录待收尾 Computer Use 走查。`/Applications/Alca.app` 仍为 M41.1 未覆盖。

## 历史 M42

[第六阶段与 T051 实测](specs/042-event-understanding/verification.md) · 候选 `c4fed7302f`（隔离包 `/Volumes/Lenovo PS10/Alca-Work/builds/m42-c4fed7302f/Alca.app`，`app.asar` SHA-256 `6194be249a72c851496f9090d1af9adc40d850778a5b3f6ccc7b3f90ddf4240f`）已完成真实 106.4m/35m/20m CC 中文长活动全链路、AV1/Opus 音轨完整性、子进程取消与 `ALCA_EVENT_TMPDIR`、高负载并发稳定性（3× `--maxWorkers=4` 含并发 `ffmpeg` + `--maxWorkers=1`，67 文件 749 项全绿）及断盘重连独立验收，验收等级 `local_artifact`（`product` 为 `NOT_VERIFIED`）。[T049–051](specs/036-event-desk/tasks.md) 与 [T052–072](specs/042-event-understanding/tasks.md) 均已核验勾选。仓库已统一为 `origin/main` 单主分支（历史过程分支已清理）。`/Applications/Alca.app` 仍为 M41.1 未覆盖。见 [AGY 交接](AGY-HANDOFF.md) 和 [M42–M46 方案](M42-M46-ROADMAP.md)。M35.1 T042 留待 M44 实机链路收口。

## 历史 M41.1

本地 b017a003ad，远端仅 a3d19904b5。恢复和缺件路径见[验证记录](specs/036-event-desk/verification.md)。无安装或真实平台交付。

## 历史 M36 至 M41

[T044–048](specs/036-event-desk/tasks.md) 本地产物复验通过。737ed80 验收范围为组件、真实媒体和本机语音。桌面候选 4c253a1 验至小红书本地暂存。未推产品、未覆盖安装、未发布。未验证完整活动、多说话人自动分离或真实账号。详见 [复验](specs/036-event-desk/verification.md)。

## 历史 M30.1 至 M35

M30.1 至 M35 本地独立验证通过。下一步复核并发回归、外部工具接管、真实账号和作者复用，保留 M24.1 实机缺口。

产品提交 8ec02f0d7d。五版独立验收绑定同一版本，M30.1 另验旧基线。单工位 651 项回归通过，窄栏 24 组通过。并发运行曾失败，产品实机未验，不推送安装。[复验记录](specs/031-creator-factory/verification.md) · [任务与边界](specs/031-creator-factory/spec.md)

## 历史 T031–034 本地自测

4e45009c7c · 640 项界面回归、96 项桌面交接测试与 3 条隔离浏览器路径通过。M30 从离线演示扩至应用内授权反馈触发，按账号作品显式开启，不常驻或花费。范围及缺口见[本轮复验](specs/026-creator-cycle/verification.md)。不推产品、不安装、不发布。

## 前一阶段本机自测

f27ff29680 · 创作台回归 56 文件 631 项通过，改动文件静态检查、类型检查和隔离浏览器流程通过。M30 独立离线模拟可打开。详见[实测与开放项](specs/026-creator-cycle/verification.md)。未做真实账号交付、独立 G4 或覆盖安装。

## 2027-01-01 · M26–30 本地开发

以[范围](specs/026-creator-cycle/spec.md)、[设计](specs/026-creator-cycle/plan.md)、[工作包](specs/026-creator-cycle/tasks.md)为准。M25 局部候选可复用，独立签收仍开放。初期 M30 只验证离线委托，后续范围见 T034。

## 2027-01-01 · 候选包实测进展

本地 version/m25 的 RC2 候选已实测摄影图文、素材撤回、视频选段、模型并行、重启恢复和独立测试资料回退。双站仅完成真实账号只读核验。剪映专员缺候选助手两项权限，按 Nathan 的安排先验其余项。详见[同包复验](specs/025-creator-intent/verification.md)。未完成 G4，安装版及用户资料不变。

## M24.1 与 M25 · 本地开发

Nathan 同意北极星复核建议，先做 M24.1 和 M25，M26 以后保留路线。M19 仍为安装回退点。M24 未提交实现保持。参见[规格](specs/025-creator-intent/spec.md)、[设计与验证](specs/025-creator-intent/plan.md)、[任务](specs/025-creator-intent/tasks.md)。下一篇是否能减少重复解释待真人观察。

2027-01-01 本地验证。复盘移除预填摄影来源和固定建议，练习由作者补写。M25 可选委托在当前账号稿内生成对话草稿，按用途解释建议，区分材料、异议与作者原话。撤回后检查逐字引用。分身、创作台和运营日历读取同一账号规则，临时例外不更改偏好。详见[验证与待办](specs/025-creator-intent/verification.md)。隔离测得 637 + 280 项通过；不代表真实模型、安装版或独立验收通过。

## M24 跨软件操作复用 · 本地候选

依据上轮 M24 建议与本轮推进下一阶段的指示，先做摄影图片接管。桌面副本测试和隔离浏览器已通过。外部保存为模拟，续修指令仅入输入框。未改变已安装版本和真实授权。
[规格](specs/024-photo-handoff/spec.md) · [设计](specs/024-photo-handoff/plan.md) · [任务](specs/024-photo-handoff/tasks.md)

## M23 账号记忆 · 本地候选

[规格](specs/023-account-memory/spec.md) · [契约](specs/023-account-memory/plan.md) · [任务](specs/023-account-memory/tasks.md)。在 M21/M22 本地候选上继续。仅允许隔离样例。

作者从小雀的「我的分身」查看当前平台的账号偏好，按本机配置区分同名账号。旧规则保留在未分账号稿。来源按作者允许保存的不同作品计数。可纠正、停用、恢复、删除和清除单篇线索。仅主动引用到草稿。另修复 M22 撤回反馈后，通知到达前仍可采纳旧练习的问题。

本机 ui-layout 回归 52 文件 600 项通过。隔离 Chrome 使用真实 Studio、Identity 与 StudioPrompt 组件，账号和对话写入为模拟。重启与双窗口撤回复验通过。全库文案检查仍报 1,565 处，记忆面板及其词典未命中。未做真人、账号、模型或安装版验收。回退保留独立账号存储，恢复上一候选的读取路径。

## M21–M22 本地开发回执 · 2026-12-31

基于 M20.1 本地候选与两份共享规格。账号稿采用独立 Work 与版本历史，复用编辑器和冲突处理。账号绑定指本机配置，平台登录身份仍由原流程核验。历史帖由作者单独登记，授权 JSON 只导入汇总，复盘不自动回写原稿。

本地验收包括 ui-layout 的 m21-editions、m22-feedback、return-fill、alca-schedule 和隔离浏览器的摄影流程。回执限定为本地组件与模拟桥接，未访问真实账号。未完成独立验收、正式安装或远端产品交付。回退时保留原作品与本地交付记录，停用账号稿新入口并恢复此前候选，禁止在旧版交付绑定账号稿。

## M22 本人授权的反馈导入与逐版本复盘 · 2026-12-31

已批准开发。[任务](openspec/changes/authorized-feedback/tasks.md) · [设计与验收](openspec/changes/authorized-feedback/design.md)。摄影样本隔离验证，保留用户项目、作品和登录资料。新范围不改变已安装基线。

## M21 分账号独立改稿与交付记录 · 2026-12-31

已批准开发。[任务](openspec/changes/account-editions/tasks.md) · [设计与验收](openspec/changes/account-editions/design.md)。摄影样本隔离验证，保留用户项目、作品和登录资料。新范围不改变已安装基线。

## M20.1 前序任务 · 2026-12-30

M19 为安装回退点。M20 规格 77ffebde，候选 0e67635c 完成部分本机验证，尚缺专员独立首次落轨、同包三轮及双站身份与内容证据。前次阶段记录供追溯。[任务](pai/changes/studio-m20-1/tasks.md) · [验收设计](pai/changes/studio-m20-1/design.md)。不发布，不替换用户数据。

> 本文件是 `mediadesk-dsh-desktop` fork 的唯一当前事实入口。方法依据 PAI `product-discovery`；旧 `creatorhub-desktop` 中的项目状态属于旧产品，不是本 fork 的产品基线。

## 长期方向

Alca 是理解创作者与受众的自媒体个人智能体。小雀按目标选择形式、制作作品、利用原平台授权交付并从反馈中学习。分发与社会关系由平台承载。统一入口、Computer Use 和持续共创是目标体验，仅登录验证和最终发布需要本人介入。详见[北极星](pai/roadmap/README.md)、[摄影示例与版本档案](pai/roadmap/index.html)及 [AI 开工指引](.Agent.md)。示例不代表平台接入或产品验收。

## M20 · 摄影委托与剪映专员 · 2026-12-30

Nathan 确认[摄影委托体验](pai/roadmap/M20-review.html)，授权开发、安装缺少的剪映、真实 DeepSeek 与客户端验证。个人 version/m20 先共享[任务](pai/changes/studio-m20/tasks.md)、[设计与停止条件](pai/changes/studio-m20/design.md)、[规格](pai/changes/studio-m20/specs/studio-editor-handoff/spec.md)、[执行契约](pai/changes/studio-m20/execution.json)及验收脚本。以 e8b9c231 为本次增量起点。先做 01 与 02，专员的输入和回读仅限剪映测试副本。尚无可编辑交还或双平台视频验收证据。不发布、不推产品代码、不改原工程或已有平台草稿、不变更系统授权。

## M19 · 首次体验修复 · 2026-12-30

[创作台回切和登录续填](pai/changes/studio-m19/return-and-fill.md)已交付至个人 version/m19 分支 e8b9c231。已安装的签名包对应 76e94c77，app.asar 的 SHA-256 为 f8f56cda8d4c723d864496a126838857c7758dfdfd098755562436307212b4b0。两次提交间仅有前端测试挂载调整。前述交付不改变原批准基线或整个里程碑验收等级。

独立产品复验仅覆盖本机已登录的小红书、抖音摄影四图准备，核对图片顺序、标题、正文、话题与可用发布按钮后停止，无发布。两站换装后均进入后台。清理本轮合成测试项目后复核原项目与默认工作室的作品库和暂存稿指纹一致。独立回执在仓库外 alca-design/M19/acceptance-20261230-e8b9c231/G4-head.json，临时包与过程影像已清理。视频填稿、网站草稿持久性和长期登录保持均不在结论内。

## M19 · 直接交付与代码动画 · 2026-12-30

[本机验收记录](pai/roadmap/index.html#receipt)对应隔离签名候选 743042b0。DeepSeek 完成整组改卡 6 → 8 → 撤销 → 重做，代码版与混合版各 30 秒、720 帧，在独立项目中自动暂存、右侧打开、截取另存、重启找回。G4 仅通过本机成品范围，产品验收尚未完成。跨项目不抢焦点只覆盖工具层和无头测试。两条样片只保留在本机。

作者批准[本期任务](pai/changes/studio-m19/tasks.md)、[交互](pai/changes/studio-m19/design.md)和[范围](pai/changes/studio-m19/execution.json)，后续明确授权交付与全新体验。产品已推送个人 version/m19（50bfe8ab），本机已换装并运行签名候选 743042b0，app.asar 的 SHA-256 为 07292bad59b027288e70a16396f735cb1b21b9982e6575f59502ee3cc7bf2a1b。首次启动核对为初始化会话和内置样例，未恢复已有项目、用户作品或登录。没有合入主线或对外发帖。M20 以后为讨论稿。

## M18 · 右侧创作和动态视频 · 2026-12-30

M17 已核实 b73606f4。作者授权将已验证候选推送个人 version/m18 分支并覆盖安装，保留项目、作品和登录资料，清理旧版本和缓存。按[工作包](pai/changes/studio-m18/tasks.md)、[流程与回退](pai/changes/studio-m18/design.md)和[验收条件](pai/changes/studio-m18/specs/studio-director/spec.md)执行。限本机试用，不改主线，不代发。安装结果以仓库外本机交付回执为准。

## M17 · 继续创作 · 2026-12-29

按作者追加的封面改字失败案例，补充当前稿知识卡原位重排，避免拆删和重复审批。明确请求只授权对应可撤销变更。

M16 已推至 version/m16 并安装，核对提交 5ef70626 和 app.asar SHA-256 248a0b627f8a6bd40c76c8ec6a4e4eefde6538c87368c2e1da87a1c3e9eca828。本机成品通过，待发聊天附件未跨重启保留，高负载仍慢。Nathan 确认由 Codex 统筹、隔离开发和独立复核，先在 version/m17 共享[工作包](pai/changes/studio-m17/tasks.md)、[交互与验收](pai/changes/studio-m17/design.md)和[执行契约](pai/changes/studio-m17/execution.json)。完成真实 DeepSeek、本机签名客户端及独立验证后再推送产品并覆盖安装。保留项目、作品和登录状态，不发布，不改主线。

## M16 · 快速切换项目 · 2026-12-29

M15 已交付到 version/m15，核实签名成品与源码一致。M15 只通过本机成品范围，未预热项目仍有数秒首切等待。按 [M16 任务](pai/changes/studio-m16/tasks.md)、[流程与标准](pai/changes/studio-m16/design.md) 和 [执行契约](pai/changes/studio-m16/execution.json) 工作。已授权先在 version/m16 共享规格，产品代码须等签名客户端、隔离真实模型和独立走查完成。仅在开发分支交付，不改主线、不发布，保护作者资料。

## M15 · 首次交互与输入意图 · 2026-12-29

已核对 M14 a842f081、本机安装包和共享分支，原 M14 开工记录归档。M14 本机成品通过，安装资源 SHA-256 为 e436c5acb5596c8e18191fc6b4294f9c60da89db845e9bc7a4a566d09a14736c，首次切换和媒体自动切换仍需改善。Nathan 授权先在 version/m15 共享规格。按[交互与测量](pai/changes/studio-m15/design.md)、[任务](pai/changes/studio-m15/tasks.md)及[执行契约](pai/changes/studio-m15/execution.json)开展。产品代码须经独立本机成品、DeepSeek 和仓库检查通过才推送并覆盖安装。保留现有资料和账号，不发布，不改主线。

## M14 · 连续创作与并发改稿 · 2026-12-29

本轮授权以 M13 8ed56ac9 为开发基线，已安装仍为 61b1cf07。Nathan 确认优先解决启动、切换、后台并行和图文视频协作，发布前仍可介入。按[设计与风险](pai/changes/studio-m14/design.md)、[工作包](pai/changes/studio-m14/tasks.md)、[行为规格](pai/changes/studio-m14/specs/live-editing/spec.md)及[执行契约](pai/changes/studio-m14/execution.json)推进。作者已选定未冲突的字段和素材直接采用并可单独撤销，冲突时保留双方供选择。授权真实 DeepSeek 与签名客户端隔离验证。完成工程检查、独立回执和真实样本后才推送个人分支 version/m14 并原位更新。不得发布、清空资料、退出账号或合并主线。前期方案与旧限制留作追溯。

## M13-A / B / V · 交付与首稿恢复 · 2026-12-29

本机已按本轮授权从候选 14 原位更新至候选 15，保留原配置目录及回退包。该版独立回执仅覆盖本机成品，包含空白新稿恢复、窄栏退出运行详情、分栏调宽。真实平台未发布。后续代码与安装包分别记录，未核对新包前不更新本机安装基线。

下一项为 REQ-002 和 REQ-005，范围是已由作者最终确认、项目已创建、编辑器还未回报接收结果的首稿。恢复只作用于该项目，已有暂存阻止再次导入。不保留审批、不代替用户决策、不重建同名项目。异常中断、拒绝、已接收后重启和旧数据兼容分别验证。

## M13-B · 建项与改稿返修 · 2026-12-29

按 Nathan 最新授权，本机已从 M12 原位安装 M13 候选 7，旧包和资料已备份，分支基线为 dc5d94ad。此前不替换安装版的约束只在本机试用范围解除。用户实测发现首稿送核对时对话等待 120 秒、改稿后的明确写入答复未识别。返修属于 REQ-002 / REQ-005，详见[增量验证](pai/changes/studio-m13/acceptance.md)。沿用右侧最终决定，禁止从历史确认代建或对外发布。返修只计对应候选独立回执，不继承上一包结论。

## M13 · 统一创作与真实验收 · 2026-12-29

M12 已快进主线 42c66ad8，安装版源码 c41e9e52，二者只差项目状态与验收文档。M12 独立结论只适用于本机成品。Nathan 确认 M13 五项范围，见[产品及技术边界](pai/changes/studio-m13/design.md)、[任务](pai/changes/studio-m13/tasks.md)、[行为规格](pai/changes/studio-m13/specs/studio-control/spec.md)和[执行契约](pai/changes/studio-m13/execution.json)。M13 已完成五包实现与签名包本机回归，产品采纳待确认。原安装版普通对话经真实 DeepSeek 查询当前作品，标题正确，右侧五页返回零页。首要不变量是目标一致、单项修改不会误删整稿。旧版本的状态和授权只供追溯。

## M12-R3 · 本次验收与入主线授权 · 2026-12-29

Nathan 已授权将当前版本提交到个人仓库 main，取代下文早期仅限分支的范围。以验收过的实现 c41e9e52 为准，不修改产品功能。当前已知作者反馈为对话确认后未建成项目、未写入九张卡，仍须核查。工程快进保留现有历史，不能据此宣称真实任务通过。

## M12-R3 · 已安装本机体验版 · 2026-12-29

本机源提交 `c41e9e52`，独立分支 `version/m12`，初次安装时远端为基线与规格 `62fb18c4`。使用核验过的 M11 运行时和重编译模块打包，归档与候选 11 一致。桌面入口 `/Applications/Alca.app`。12 月 29 日按 Nathan 要求将旧版 MediaDesk.app 移入废纸篓，保留旧版资料和 M11 运行时备份。独立数据目录，无自动迁移。原因是旧版保存偏好可能丢失新版排期字段。

已验范围是本机离线成品，包含真实 DSH 文件、图片与视频修改、会话并行、重启续剪、平台文稿和本地日历。独立回执在工程旁 `alca-design/M12-engineering/v11-gate4.json`。真实模型质量、实号登录、线上上传和平台回显未验，不代表用户产品验收。详见[本机验收记录](pai/changes/studio-m12/acceptance.md)。下方记录按日期回溯。

## M12-R3 · 进入工程实现 · 2026-12-28

Nathan 已确认 Alca R3 的交互和视觉，要求按原型实现，并保留 DSH 的完整右侧栏。小红书、抖音等平台创作属于右侧视图之一。首要验证在真实会话中打开图片、Word 和 PDF 并回到原来的创作位置。见 [定义与验证](pai/changes/studio-m12/design.md) 和 [工作包](pai/changes/studio-m12/tasks.md)。M11 仍为已安装基线，M12 尚无产品回执。旧审核包中的七个草案不直接执行。

## M12 R3 · 图片与视频编辑 · 2026-12-28

Nathan 确认 R2 图文交互效果通过，并新增图片、视频均可经提示词编辑与微调、视频可剪辑的要求。R3 在同一创作台验证选图或选段、连续提示、右侧预览、精调和撤销。待验证作者能否看懂修改范围并顺利改稿。R2 的通过仅限交互方向，R3 尚待体验，M11 仍是安装基线。离线演示没有接入真实模型或交付成片。

评审稿位于 `~/Documents/Codemylife/alca-design/M12-R3/`，入口 `index.html`、`PRODUCT.md`，走查结果在 `evidence/`。旧版记录按当时结论保留。

## M12 R2 · 体验门禁 · 2026-12-28

Nathan 确认 MediaDesk 更名 Alca（海雀），Muse 更名小雀，CLI 目标名 `alca`，标语 **Think with you. Create for you.**，标志为极简黑白海雀。品牌决策生效，安装包、命令、数据与登录迁移未执行。

R1 未通过。资料索引和暂存作品缺席，运营、账号和发布准备的交互需重做。M12 处于设计验证，R2 等待 Nathan 体验。最关键的未知是作者能否从资料回到未完稿，给不同账号安排独立副本，再找回当时图序和版本。不得据旧七份草案派工。上方 build 和 local_artifact 沿用 M11 工程状态，不代表 M12 通过。M11 仍跟踪冷启动、正文耗时与旧账号登录保持。

独立评审包位于本机 `~/Documents/Codemylife/alca-design/M12-R2/`，入口为 `index.html`、`PRODUCT.md` 和 `REVIEW.md`。

## M11 首次切换、配图与个人稿流程 · 2026-12-28

本机已安装 M11 增量包。[设计与范围](pai/changes/studio-m11/design.md) · [流程对照](pai/changes/studio-m11/flow.html) · [工作包](pai/changes/studio-m11/tasks.md) · [专项复验](pai/changes/studio-m11/acceptance.md)。本次覆盖真实并行会话、原项目重启复用、跨项目账号差异和右侧图片。保留写入确认与账号隔离。仍需跟踪冷启动和历史加载，未对外发布，未作全产品验收。

## M10 连续创作 · 2026-12-28

M94-V 回执仅限 a8b9253a 本机签名包，已安装。Nathan 批准切换、后台并行及账号复用的 [M10 规格与准入](pai/changes/studio-m10/design.md) 和 [工作包](pai/changes/studio-m10/tasks.md)。M10-V 本机独立复核及[安装版实测](pai/changes/studio-m10/acceptance.md)已完成。实测基于 e860061f，范围限于文档列明的样本，产品级验收待定。保留目标文档和原项目数据，禁止自动发布。

## M9.4 返修 · 2026-12-28

841a899e 已签名安装。用户在当前项目生成 12 张卡片，两次等待确认超时，未写入作品。原验收未覆盖这个分支。M94-A/B 已通过组件测试。模型确认时限到达前保留当前会话的预览，过期仅供本人手动保存。项目首次打开并行加载应用静态资源及本项目服务，等待认证和工作区就绪，无会话不再固定等待。沿用 M9 的本机验收、隔离与恢复约束。

## M9.3 真实对话验收 · 2026-12-28

b24ca506 的安装复验和备份已完成。本轮 M93-A/B/V 沿用本机工程验收范围。真实 DeepSeek 模型已复现第二轮含「核对新项目」被错当首次提问。作者要求真实模型生成图文到两站编辑器，明确不发布。此次修复限制在引导、项目工具、审批和新项目首稿接收链路。已批准的卡片由目标项目本地排版，禁止传源项目文件。真实结果另存本机验收目录，不把模型响应或账号信息提交到仓库。

## M9.2 本机联调记录 · 2026-12-28

- a19937f0 的签名包通过同窗口项目切换、独立未发送输入、对话建项目原位核对与首稿、导入和图文预检。建项目用本机模拟模型触发真实工具。进入新项目会初始化独立工作环境，切回保留原页面。
- 真实登录测试采用 563d6083 客户端和三张合成图，在原官网编辑器内加载修正后的适配函数补填抖音空稿、核对两站。标题、正文、话题、三张图顺序与发布控件均已读回。小红书把部分换行显示为空格。未点击发布，未验证线上提交结果。关闭测试时自动化会话断开，未重发。
- 两站清空文件框后按缩略图视觉顺序核对，不推断服务器已收妥原件。抖音仅识别指定空行结构，已有稿件拒写。其余站点当前验证层级为离线表单。安装回退保留 d1975394 与用户数据。独立验收证据随本机交付。

## 当前目标

- 负责人已纠正：**唯一产品基线是基于开源 DSH Desktop 做二次开发**；目标是真实 Electron 桌面客户端，不是浏览器网页，也不是在本 fork 中嵌入旧 `creatorhub-desktop` 产品。
- 目标界面/功能输入是设计图稿与交互原型：`~/Documents/Codemylife/creatorhub-desktop/docs/assets`、`docs/prd/studio`。它们是设计与需求证据，不是本 fork 的代码基线。
- 当前已完成规划稿 [docs/plans/mediadesk-dsh-desktop-plan-20261225.md](docs/plans/mediadesk-dsh-desktop-plan-20261225.md)、上游代码拉取、旧仓库清理和 **M1 上游 Desktop 基线验证**；开发分支 `mediadesk/desktop-client`（基线 `e018ed8`，计划提交 `8fb09ff`）。M1 记录见 [m1-baseline-validation-20261225.md](docs/plans/m1-baseline-validation-20261225.md)。
- 旧 MediaDesk 仓库已清理并推送设计基线分支 `mediadesk/dsh-client`（commit `c6f69c0`）：只保留 `docs/assets`、`docs/prd`（去除过程校验脚本）、`docs/product.md` 与本规划，旧代码仍在 `main` 历史；工作目录 `~/Documents/Codemylife/creatorhub-desktop`。旧的失败 Web 皮肤目录 `mediadesk-dsh` 已删除。

## M9 · 右侧工作台与平台协作

M8 已合入个人主线 de56bae4。当前按 [工作包](pai/changes/studio-m9/tasks.md)、[设计与测试矩阵](pai/changes/studio-m9/design.md) 与 [用户路径](pai/changes/studio-m9/specs/live-studio/spec.md) 执行。以下历史记录用于追溯。

## M8 · 工作室交付

[复验步骤及范围](pai/changes/m8-continuity/acceptance.md)。已实现原图直达右侧、无文件知识卡排版、本机多项目切换和官网交接核对。独立回执与版本应用一起归档，只认回执所绑定的提交与范围。真实账号上传、发布和完整产品验收仍未验证。

作者补充明确，主流程为 Muse 直接将图文放到右侧对应平台创作区。无需解压或自行导入。旧压缩包仅供手选兼容，禁止作为模型的交付物。用户确认后才向官网填稿。

Nathan 于 2026-12-27 根据安装版实际使用要求修复并提交、合入个人仓库主线。旧实现可被替代，保留最近上传的目标全文，禁止抹掉历史、发布用户作品或更改现有数据。见 [M8 设计与准入](pai/changes/m8-continuity/design.md)、[工作项](pai/changes/m8-continuity/tasks.md)、[验收](pai/changes/m8-continuity/specs/studio-flow/spec.md)。

本版基于用户主分支 03e2c6d 的产品目标和本机 M7.2 05 应用快照。主分支锚点指向交接前的用户仓库，桌面源码来自 DSH e018ed8，保留原许可证。

## M7 · 2026-12-27

Nathan 要求修复同级交付目录 2026-12-27-验收 所列问题并重新设计。M5 旧的外来目录接入方向已由“独立实现相应能力”取代。Nathan 已审核 M7.2 整合稿和过程文件，明确扩展中心放左侧，其他方向通过。工作室的创作、资料、作品与任务需通过 Harness 工具读写和可逆删除。参见 [补充规格](pai/changes/muse-m7/approved-flow.md)。以 [M7 设计和准入](pai/changes/muse-m7/design.md)、[任务](pai/changes/muse-m7/tasks.md) 和 [25 项复测](pai/changes/muse-m7/specs/creator-continuity/spec.md) 为准。当前产品验收失败，上一轮的本机回执不升级为产品通过。只用合成资料和授权测试接口，不覆盖个人配置、安装或外发。

### M7.2 本机结果 · 2026-12-27

- 隔离交付及复测（../mediadesk-delivery/2026-12-27-M7/index.html） 与 开发记录（../mediadesk-delivery/2026-12-27-M7/开发与验收.md）。使用随附的「启动 M7.command」，不覆盖安装。候选 05 的 app.asar SHA-256 为 `ad23c408b3742fe23f06952cb77a68d77afe24929944e57179b766abf91239c4`。
- 左栏扩展中心，中间会话，右栏预览过程文件后返回原稿。标准创作会话的 mediadesk_studio 支持临时稿、资料笔记、作品和本地计划的查询、填写、可逆移除和恢复。写入须作者确认，版本过期、取消和超时不写入。05 修正手填规则随学习记录被清空的反例。
- 11 项构建检查、6 个客户端模块的 2,386 个测试及 05 隔离桌面回归通过。两次授权 DeepSeek 合成请求，桌面使用原响应回放。独立 G4 本机复核（../mediadesk-delivery/2026-12-27-M7/验收/独立复核/结论.md） 范围为 local_artifact，产品 NOT_VERIFIED。25 条原问题加 2 条新增要求按实测范围已验证 18 项、部分验证 5 项、待外部验证 4 项。
- 仍有多实例冷启动波动，未完成跨版本恢复、独立库记忆迁移、账号级验证、真实平台交接、外部剪辑软件接管及作者盲评。未使用个人配置做验收，无覆盖安装、推送或代发。

### M7.2 安装回读 · 2026-12-27 18:22

Nathan 在本机交付后明确批准覆盖安装。原位更新为 M7.2 候选 05，路径 `/Applications/MediaDesk.app`，签名包内部名称仍为 MediaDesk Preview，app.asar 指纹与上文一致。原 0.1.130 应用原包已保留在 `~/Library/Application Support/MediaDesk Backups/20261227-182240-before-M72-05/MediaDesk.app`，前后指纹与签名均通过。新版从已安装路径使用隔离临时配置完成两次启动、左栏扩展及双平台草稿恢复。旧 MediaDesk 与 MediaDesk Preview 数据目录各自保留，未执行个人数据迁移或真实账号操作。此前的不覆盖约束仅在本次安装范围内解除。验收级别仍为 local_artifact。

## M6 · 2026-12-27

Nathan active Goal 补充独立 DSH 插件、前后端适配层与 .mediadesk 持久化，允许云端推送。详见 [设计与契约](pai/changes/muse-m6/design.md)、[任务](pai/changes/muse-m6/tasks.md)。新插件作为独立增量，不取代 M5 预览，不向上游推送任何内容。先临时目录安装还原，真实用户数据不自动迁移。

本机归档 ../mediadesk-delivery/2026-12-27-M6。独立源码和安装包在 [myjnathan/MediaDesk 插件分支](https://github.com/myjnathan/MediaDesk/tree/9d23727f53c5c6146dc254a900d5918b887c9567/plugins/mediadesk-studio)。主分支和设计分支未改，原 fork 不向 deepseek-ai 推送。插件 0.1.0 的 tgz SHA-256 为 aca81a0325e53a6aefc0c2a184fc2a83d70443d7e72743d4047f85493225a71b。
- 0.3.0-rc.5 官方 CLI 和 0.4.0-alpha.1 本地开发版各自的临时 Web 配置均通过离线安装、真实 UI 两篇稿件、采纳前后与重启，0.4 另读 0.3 同一目录全文件哈希一致。领域服务与 UI 不依赖 DSH，版本化接口与适配器单列。
- ~/.mediadesk 按宿主配置路径、项目和平台分隔。MCP 本地记忆图谱记录明确偏好与七类改稿线索，仅采纳后进创作指令。用户日用配置未动，未迁移 M5 资料，未验证长期效果或真实发布。

## M5 · 2026-12-27

Nathan 确认 M4 两项可用，批准 M5 原型方向并要求长任务实现、功能实测、多项目文件夹可见及本地 LobsterAI 套件、技能和连接器对接。对照同级 2026-12-27-M5-design 中的 20 条路径。当前宿主调度与交付，两名隔离实现者和独立只读复核。仅本机预览，禁覆盖安装、代发、修改系统权限、外部 CLI 代工和真实账号操作。见 [设计与回退](pai/changes/muse-m5/design.md)、[工作包](pai/changes/muse-m5/tasks.md)。未验证的外部连接和 G4 保留。

M5 本机交付见 ../mediadesk-delivery/2026-12-27-M5/交付。app.asar SHA-256 ccd6e602b0601bb54abb400389d5c0099b10eaa56d2db5533f70a6126c64e312。上文 G4 保留项已在第六版独立复测，local_artifact PASS，product NOT_VERIFIED。304 个文件 4942 客户端用例、29 个桌面用例、实机双项目、引用、历史、扩展、启动与字幕通过。已知重启回作品第一页，未发稿复用并提示。正文索引未启用，账号连接与脚本执行未验证。

## M4 · 2026-12-27

Nathan 依据两段实际对话批准推进 [M4 任务](pai/changes/muse-m4/tasks.md) 与[验收设计](pai/changes/muse-m4/design.md)。上次限时任务已结束。本轮独立本机开发，不修改用户配置、不发布。

- M4.1–5 本地候选位于 同级目录 `mediadesk-delivery/2026-12-27-M4/交付`，包含 index.html、开发记录.md 和应用。上轮 12-26 包原地保留。变更来源为 2aafafcb 及先前工作树，交付包 app.asar 哈希前缀 ac30a4f4。
- 预览会话装配 Muse，默认隔离开发工具和个人技能。两种电脑操作开关下的本地测试适配器捕获 6 次请求。恢复、压缩仍带新身份。字幕可以发送前手动选文件或副本。四个样本与英语离线模型缺失路径已核对。电脑操作交接须明确核对副本。
- 证据限本机，11 项构建、26 项桌面测试、客户端与 Host 等 17,628 项通过、1 跳过。真包字幕与完整工作室流程通过。未使用真实账号、远程模型、真实项目或已授权的第三方剪辑器。未自动迁移作者已有自定义提示。以下为前版本记录。

## Muse 创作工作室当前进度 · 2026-12-27

Nathan 当前 Goal 已授权在本 fork 继续本机开发。下面的 M1、M2、M2.1、原型限制和待办均保留作历史追溯。产品以这里、[本批任务](pai/changes/muse-studio/tasks.md)、[工作室说明](docs/plans/muse-studio.zh.md) 与 [本机自测回执](pai/changes/muse-studio/progress.md) 为准。

- 交付候选在同级目录 `../mediadesk-delivery/2026-12-26/交付/MediaDesk Preview.app`。同目录 `index.html` 为离线指南，`练习.html` 可比较影片，`design/index.html` 是界面与交互记录，`开发记录` 包含验收范围。使用 Apple Silicon Mac，临时签名，未公证或覆盖安装。无合并、提交或推送。
- 创作者从工作室进入。可本地编辑、版本回看、跨端分稿、资料转稿、管理本机偏好和提醒、整理作品与素材、准备自动化、编辑文档/图片/视频、进入设置管理扩展。模型由用户自行配置。普通包保留原流程。预览使用独立工作目录并关闭上游产品统计，早期测试事件是否产生无法追溯。
- 电脑操作已有工作副本、授权与接管入口、受限播放控制、剪辑单导入。程序桥以受控窗口检查，未验证真实剪辑器或付费模型。七站后台与三个辅助交接入口使用离线样本，未登录或对外发帖。平台审核结果应以官网为准。
- 本轮是本机 Electron 交互与运行时自测。尚缺独立 G4、真实模型和剪辑应用、真实账号发布回执、完整 Today/LobsterAI 功能对照验收、长期迁移与正式分发。不得将创作界面、预览副本、桥测试或网页样本解释为上述缺口已通过。

## 非目标

- 不再把 `mediadesk-dsh` 的 Web 皮肤或新浏览器页面当客户端交付。
- 不以 `creatorhub-desktop` 旧 Electron 应用为产品底座；不把其旧运行时/旧 UI 搬进本 fork。
- 不在规划/验证前改产品 UI、删除旧代码、覆盖 `/Applications/DeepSeek Harness.app` 或 `/Applications/MediaDesk.app`，不读/写正式用户数据，不调用未授权付费模型，不发布外部平台内容。
- 不向官方上游推送；本 fork 只保存经授权的本地开发提交，不改用户现有官方 DSH 配置或更新源。

## 完成定义

最终交付是可安装、可启动的 MediaDesk Desktop 客户端，底层为 DSH Desktop fork：有真实原生窗口与本地隔离数据生命周期；按设计稿完成四主导航、Muse 常驻对话、创作三栏/多模式/多版本、资料、作品、任务、工具/账号/审阅交付；真实 DSH session/tool/权限/恢复支撑，无伪成功，真实外部能力另有验证回执。当前级别 `local_artifact`，各阶段仅承认对应回执的本机结果。独立复核尚未完成。

## 已确认证据

| 证据 | 能说明 | 不能说明 |
|---|---|---|
| 用户 2026-12-25 纠正：「creatorhub-desktop 作为唯一产品基线」错误；要基于 DSH Desktop 做二次开发 | 产品代码基线与交付形态纠正 | 全部设计/功能已实现或可开工 |
| 官方仓库 `https://github.com/deepseek-ai/deepseek-harness`，MIT，本次 clone `master@e018ed8b99eca2bef24dcd5299146e4e9ab002c4`，根包 `0.4.0-alpha.1` | 开源 Desktop 源码已实际取得（`apps/desktop`、`apps/desktop-host`、`packages/client/*` 等） | 本机依赖已安装、可构建/可运行、产品通过 |
| `apps/desktop/README.md` 与包脚本 | 上游 Electron 壳、Electron Node 模式承载 Host、窗口/后台/退出/安装/更新均有工程路径 | 本机 Node/磁盘足够；UI 已符合 MediaDesk 设计 |
| `packages/client/AGENTS.md`、`packages/bundle/web-app/cordis.patch.yml` | UI 是 Cordis 插件/slots 结构，可新增 MediaDesk 品牌、主题、页面插件并按 bundle 装配 | 所需替换范围/工作量已通过尖刺；只改主题即可完成设计 |
| `mediadesk-dsh` 仅 Web 皮肤与 `creatorhub-desktop` 旧应用 | 上一轮失败样本参考 | 两者都不是本次产品基线 |

## 未验证与缺口

当前未验证范围见上文「Muse 创作工作室当前进度」。下面为 M1 和 M2 验证时的原始结论。

- **H1 已通过（仅上游基线）**：使用官方独立 Node 24.22.3 与 pnpm 11.28.5 完成锁定依赖安装；原样 `0.4.0-alpha.1` 完整构建 mac-arm64 未签名 `.app`，成功启动真实 Electron/欢迎窗口与 `dsh-app://app/` 主工作区，SIGTERM 退出无残留，用同一隔离目录重开成功。产物 1.0 GiB，ad-hoc 验证通过；未改官方源码。仅证明 M1 基线，不是 MediaDesk UI/产品通过。
- **H2 本机自测通过，待独立复核**。在 fork 的 `ui-layout` 内选择专属外层布局，复用单一 DSH 编辑器。设置通过 `shell.settings` 插槽打开，常规构建走原布局。结论限于未发送草稿和空白场景，未覆盖真实生成时的会话切换。
- **H3 未过**：结构化创作、版本保存/重开、引用/审核等领域能力尚未以本 fork 的 `packages/mediadesk/*` 插件落地；旧原型为本地离线模拟，不能当实现。
- **外部条件**：真实模型费用/质量、平台授权与回执、Computer Use/系统权限均未授权验证；M5 条件项单列。
- **范围确认** 2026-12-26 Nathan 批准 M2、M3 行为规格与验收设计。详见 [M2 对账](docs/plans/m2-workspace.zh.md)。

## M2 历史本机开发自测 · 2026-12-26

候选包位于 `apps/desktop/.desktop-build/targets/mac-arm64/mediadesk-preview/mac-arm64/MediaDesk Preview.app`，Bundle ID 为 `com.myjnathan.mediadesk.preview`。仅供本地 Apple Silicon Mac 试用，ad-hoc 签名，未公证，未安装。图标、欢迎、菜单与配置来自独立预览分支。使用现有 DSH 会话、设置和工具入口，未改会话内核。未连接真实模型、创作身份、资料库、作品库、发布或后台创作任务。

- M2-01 本地 Node 测试 2/2。核对包名、标识与无协议注册，`codesign --verify --deep --strict` 通过。app.asar 的 SHA-256 为 `a3032f852c7436aa9ce1da740e7c08c2c2eef90667277a6448bc8de893df76ef`。
- M2-02/03 用 `node apps/web/tests/mediadesk-preview.smoke.mjs` 启动打包后的 Electron，使用临时用户目录。欢迎文字可见，空密钥不能保存。返回后进入工作区，在 Muse 写入未发送输入，连切资料、作品、任务、创作并打开完整对话、侧栏和设置。检查编辑器对象和输入内容。两次启动复用隔离目录，未创建传入的其他 DSH_HOME。[重开后](docs/plans/evidence/m2/reopened.png)可继续输入，本次观察到上次未发送的文字仍在。未验证异常退出后的恢复。
- M2-04 实际渲染器中用长输入检查 1440、1280、1081、1080、1024、851、850、390 像素视口，核对导航边界、横向溢出和草稿。深色用系统偏好模拟。视口模拟不代表原生窗口允许缩到对应大小。
- 与设计库的 readme-main-workspace.png 对照，[1440 像素实机视口](docs/plans/evidence/m2/size-1440.png)保留顶部四入口、约 32% 宽的 Muse 和右侧配文区。空会话沿用 DSH 的居中编辑器。设计图所示的底部对话、平台标签、成品分页、缩略图、保存和审核均未做成品态验收。
- M2-05 完整构建 11 项通过，前后端类型检查 2/2，GUI 16,494 通过、1 跳过。原版 Web 布局回放 11/11。首次截图发现欢迎页截字，增加失败用例后缩短说明，复用同一运行时重建桌面包，桌面测试在并发时有 1 项超过 5 秒，该文件按原时限单跑 16/16 通过。复用已构建的 Electron 44.11.5，完整套件以 3 个 worker 和 15 秒用例时限复跑，2,262 通过、46 跳过、0 失败。最终包的启动旅程、离线插件与 Office 运行时检查通过。
- 文档检查仍有三类存量问题。原规划和 M1 缺翻译，原规划有换行问题，项目状态与旧计划有提交哈希规则冲突。本轮六组双语文档定向检查通过。
- 截图包括[欢迎](docs/plans/evidence/m2/welcome.png)、[创作](docs/plans/evidence/m2/creation.png)、[设置](docs/plans/evidence/m2/settings.png)、[深色](docs/plans/evidence/m2/dark.png)和[窄屏](docs/plans/evidence/m2/size-390.png)。均为隔离测试。

## M2.1 · 你的专业自媒体陪伴伙伴

2026-12-26 Nathan 确认 Today 风格并要求继续修改。风格原型在设计库 docs/prd/studio/today.html。原则是 Muse 陪伴同一创作上下文，专业能力由需要它的人按需打开，修改与发布由作者确认。

- G0 从已选定的山水样稿出发，验证打开会话工具与设置时能否继续同一份输入。与上一版本分栏空态对照。未证实插件生态兼容或用户长期采纳。
- G1 W3/W4 延伸到本机 M2.1 外观与入口。保留四入口、原生设置、会话与右侧工具。只读设计样稿明确标识，不写作品、发消息、安装插件或读取个人资料。第三方支持仅作设计。
- G2 预览壳使用可选工具入口和现有右栏生命周期，保留原始会话子树与配置来源。未挂载时不调用控制器。若需复制编辑器、另存凭据、旁路权限或替换会话内核即停。HTML 可单独试验交互，不装入客户端。
- G3 本次状态检查 STATE_OK，单人本机分支停在 M1 验证提交。逐项核对未提交 M2、设计库新增的 Today 原型、M2 规格和原生运行时。只在已有候选上增量修改，有原包和改前源文件备份，可逐项还原。普通 DSH 仍走原布局，无推送或合并。
- 复测范围是工具打开和关闭、设置、切页、浅深色、窄屏、草稿节点和页码保持。打开工具导致草稿重置、误跨会话、插件缺席阻塞主流程即拒绝。原型另验隐藏、固定和撤销，正式第三方接入另行评审。

```mermaid
flowchart LR
 A[填写未发送草稿] --> B[浏览样图第二页] --> C[工具箱] --> D[关闭并保留第二页]
 D --> E[设置] --> F[切资料再回创作] --> G[核对编辑器和页码]
 B --> H[未挂载工具] --> I[不调用工具且能继续创作]
```

### 最新反馈与隔离试验 · 2026-12-26

Nathan 认为打开整套 DSH 工作区会打断创作，要求参考 LobsterAI 的融入方式，保留 Today 视觉，并补齐套件、技能、连接器管理。上面的原生工具旅程只记录候选行为，不再作为目标体验。暂不替换原生会话或工具实现。

- 设计库 `creatorhub-desktop/docs/prd/studio/muse.html` 独立于 `today.html`，两份原型使用不同的存储键。验证从输入框使用技能、从检查结果预览首句、采纳与撤销、停用依赖、断开示例连接、窄屏与跨稿阻断。禁止把本地示例解释为平台连接、插件兼容或发布成功。
- M2.1 本机候选已修复 Muse 独立 SVG 解码。旧包复现 EncodingError，新包重跑预览旅程与离线运行时成功，布局、侧栏、主题、通用设置 66 文件 822 项通过。应用路径同上，严格签名检查通过，app.asar SHA-256 为 `6c6823d38a74541a8d012ce82a41ca51d0331aa77666a0ac3c996ce3f8e51124`。上文 M2 指纹仅对应原候选。未将 HTML 交互接入桌面包。

## 上轮计划（已由最新 Goal 扩展）

先由 Nathan 评审新版交互原型，将确认的范围回填规格。在隔离目录独立复核 M2，补检原生菜单、Dock 图标、退出确认、键盘可用性、与官方目录隔离和设计图差异。当前仅有执行者自测，无独立 G4 回执，未合并。再评审 [M3 行为规格与八组用例](docs/plans/m3-creation.zh.md)，先聚焦小红书图文的一次委托、局部修改、保存和重开。实现与真实素材、模型费用另行确认。

## M2 历史授权与边界

允许本地 M2 修改、构建与隔离验证。禁止正式安装、覆盖已有应用或用户数据、外发、付费、推送、公开发布及 M3 业务实现。M1 本地回执不延伸到 M2。

## 下一步

M42–M46 研发已全部合入 `main`。下一步执行收尾 **L1/L2 连续流程核验 + 独立 Computer Use 跨功能交互专项验收**（对照 `msg_ebb97e62b0fa` 与 `product-evaluation` 规范），汇总 M42–M46 全部已记录的 UX 观察项与实操发现并出具仓库外专项验收回执。M35.1 T042 因本机未安装剪映/PS 保持阻塞标注。

### 旧安排

M30.1 至 M35 本地独立验证通过。下一步复核并发回归、外部工具接管、真实账号和作者复用，保留 M24.1 实机缺口。

### 历史安排

M13 见[签名候选与复验记录](pai/changes/studio-m13/acceptance.md)。安装版与候选包分离，后续核对独立回执并优先减少新项目首稿等待。以下 M12 目标保留。

优先完成当前会话文件自动露出、预览即编辑、平台适配及对照验证。真实账号联调单独记录。

## 本轮授权与边界

Nathan 已确认（2027-01-02）：Antigravity 负责规划、架构、调度与独立只读验收（严禁代改产品代码），Claude Code 为唯一主开发实现者；授权下载公开 CC 许可中文长活动录像至外盘 `/Volumes/Lenovo PS10`；每版补齐 Spec 并通过独立 `pai-gate4/v2`（`--require-ui-parity`）后快进并推送 `origin/main`，不覆盖安装 `/Applications/Alca.app`，保留现有项目、作品与登录状态，不真实发布；M43 先按 -14 LUFS / -1 dBTP / 48kHz 24-bit WAV+MP3 参考标准（不声称台方认证）；M44 仅做只读探测、开源许可审计与本机免费/已有工具适配。授权内可逆且推荐明确的中间决策转交 `bot:大总管` 事项 1；M42–M46 收尾后执行独立 Computer Use 跨功能交互专项验收。

### 历史范围

按 Nathan 要求开发 M13，使用真实客户端及授权 DeepSeek API 验证并修复。使用合成样本和独立目录，不上传私人资料，不操作原账号，不代发，不替换安装版或合并主线。Nathan 已允许将规格和本轮候选推送至个人仓库 version/m13。以下为旧记录。

M12 仅向本人 version/m12 共享已核 M11 源码及本轮规格。复核后本机实施，禁止改主分支、覆盖安装、代发、改系统权限或提交个人资料。下面为历史范围。

Nathan 已于 12 月 28 日续开上一轮八小时后的剩余工作。上轮仅文件与平台切片完成，基线 60cb0357。按新指令验收后推送个人仓库 version/m9 并覆盖安装。保留作者项目、资料、账号、目标文档与可恢复备份。只用当前 Codex 宿主。不得对外发帖、自动登录或变更系统权限。

### M6 历史授权

Nathan 允许云端推送，本轮仅向本人仓库创建插件独立分支；未授权改系统权限、覆盖安装或真实账号发布。M5/M6 的回执均不代表产品发布。

### 上一轮授权与边界（已结束）

Nathan 新 Goal 明确批准沿 Muse 推进客户端，更新 Harness 文案，去除首次 API 阻断，增加 Today 与 LobsterAI 能力、媒体编辑、平台后台及 Computer Use。已解除上轮 M3 仅规格的限制。本地研究、开发、打包与隔离自测，8 小时内自主取用具备条件的工作包。现有 G4 缺口仍保留。禁止擅自付费、改系统授权、安装覆盖、推送或真实对外发布。

[任务](pai/changes/muse-studio/tasks.md) · [设计、WBS 与回退](pai/changes/muse-studio/design.md) · [规格](pai/changes/muse-studio/specs/creator-studio/spec.md) · [开发过程](pai/changes/muse-studio/progress.md)
