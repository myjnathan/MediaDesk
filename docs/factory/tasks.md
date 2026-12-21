---
created: 2026-12-21
updated: 2026-12-21
---

# 首版工作包与可执行任务

[跨包行为规格](spec.md) · [范围与版本](wbs.md) · [调度入口 #50](https://github.com/myjnathan/MediaDesk/issues/50) · [首轮反例](runs/p69-validation.md) · [P5 验收](../prd/p5-review.md)

## 领取约定

- 优先处理在途回执。启动获准后，V01–05 无互相依赖，可按编号串行或在隔离目录并行验证。V06 受前置证据和模型授权限制。验证只交付能判断方案的证据。候选实验不直接合入生产。
- U01–05 为首版计划，按范围转 Build 后才可实施。依赖包必须交付所需证据，单看 closed 不算通过。已有专项优先验证差距，若已满足就复用，不能以更换编号重写。V 与 U 之间的产品化缺口在对应 U 包先补生产路径再验集成。V01 的正式修复归 U01，V02 的本地状态处理与 V03 归 U03，V04 归 U01，V05 归 U02，V06 归 U03。缺少写入许可时 A05 保持阻塞，U03 只能使用本地交接。
- 每次领取一个完整结果。任务编号为工作包加两位序号。01 固定失败输入与对照，02 实施最小变更，03 独立复测并提交反例，04 交接。序号严格递进。[P] 表示满足前置后可跨包并行，还须检查写入文件、接口、测试设备和外部账号无冲突。
- 所有 04 共用[交接记录](agents/task.md#中断与交接)。仅交留样编号与结论，不向执行方发送隐藏输入。仅调度或独立方放行。失败恢复旧构建和兼容快照，未知外部结果先查，禁止盲重试。以 [P6.8](../architecture/engineering.md) 和 [P6.9](../architecture/migration.md) 为准。
- 默认仅读当前卡和链接用例。缺角色、写权限、输入或完成定义则列缺口，换无冲突就绪项。无可领项时保存恢复条件。估算按验证与一次复测，未知外部等待单列。标记不代表已派工。

## V01 · 限制 MCP 子进程继承环境 · [#51](https://github.com/myjnathan/MediaDesk/issues/51)

WBS 5.1 · [T4 · J09 · A06](../prd/agent-tools.md) · 基础设施 · M · 依赖 无。未知项为不同系统的启动变量。

- V01-01 [P] 固定对照。合成父变量可见、显式变量可见。
- V01-02 在 `packages/core/src/mcp-client/stdio-transport.ts` 对应边界完成。只传最小启动环境与授权配置，保留凭据注入。
- V01-03 独立验收。父变量不可见，显式配置可用，撤权后不重用，异常日志不含明文。复跑 MCP 组及新留样。
- V01-04 按统一约定交接，记录不同系统的启动变量的结论及未验项。

## V02 · 同名旧稿不能充当本次交付凭据 · [#52](https://github.com/myjnathan/MediaDesk/issues/52)

WBS 9.1 · [T0/T6 · P04–05 · Q06](../prd/content-delivery.md) · 交付 · M · 依赖 无。未知项为可回读字段不足时保持待核实。

- V02-01 [P] 固定对照。同名缺图、逆序或旧版仍被标记 verified。
- V02-02 在 `apps/desktop/src/main/xhs-draft.ts` 对应边界完成。隔离模拟首次保存与重启查询，按稳定账号、版本、正文、媒体顺序判定。
- V02-03 独立验收。完整证据才通过，错稿拒绝，证据不足待核实。重启零重投，成功端不动。不得接入真实平台。
- V02-04 按统一约定交接，记录可回读字段不足时保持待核实的结论及未验项。

## V03 · 重启后保留未决外部调用 · [#53](https://github.com/myjnathan/MediaDesk/issues/53)

WBS 2.1 · [T3 · J03/J04 · Q06](../prd/agent-execution.md) · 执行引擎 · M · 依赖 无。未知项为不同工具的查询能力。

- V03-01 [P] 固定对照。进程退出后未知调用状态丢失。
- V03-02 在 `apps/desktop/src/main/story-checkpoint.ts + packages/core/src/storage` 对应边界完成。隔离实例在写入意图、调用中、回执落盘后分别中断，比较 SQLite 与内存。
- V03-03 独立验收。未知只查询，已取消不启动，已完成不重复，迟到结果不覆盖手改。记录副作用次数与恢复耗时。
- V03-04 按统一约定交接，记录不同工具的查询能力的结论及未验项。

## V04 · 干净构建、运行时和安装回退 · [#54](https://github.com/myjnathan/MediaDesk/issues/54)

WBS 12.1 · [T1 · P6.8 §6](../prd/rules.md) · 发布工程 · L · 依赖 无。未知项为交互桌面及签名条件。

- V04-01 [P] 固定对照。两个旧归档目录缺失，前台检查超时。
- V04-02 在 `.github/workflows/release.yml + electron-builder.yml` 对应边界完成。隔离复现归档、对比受支持 Electron，核对下游消费者及保留 verify 的方案。
- V04-03 独立验收。清单内文件齐全，macOS 和 Windows 分列，测试前台失焦保护及旧包恢复。未测平台待验，禁止发标签或替换安装。
- V04-04 按统一约定交接，记录交互桌面及签名条件的结论及未验项。

## V05 · 升级后重开旧作品并无损回退 · [#55](https://github.com/myjnathan/MediaDesk/issues/55)

WBS 8.1 · [T2 · A07 · J05](../prd/A07.md) · 存储 · M · 依赖 无。未知项为旧格式与缺失外部目录。

- V05-01 [P] 固定对照。百次提交只验证最后一版，跨版本恢复未验。
- V05-02 在 `apps/desktop/src/main/library-migration.ts + works.ts` 对应边界完成。用隔离快照、长文、共用视频、外部引用演练改名、断电、磁盘满与重复迁移。
- V05-03 独立验收。核对账号、修订、文件摘要及回执，原件零修改，升级后增量不丢失，无法回放时只读。
- V05-04 按统一约定交接，记录旧格式与缺失外部目录的结论及未验项。

## V06 · 普通 API 完成双语创作并安全恢复 · [#56](https://github.com/myjnathan/MediaDesk/issues/56)

WBS 2.2 · [T3 · J04–05 · Q01–02](../prd/A01.md) · 执行引擎 · L · 依赖 [#51](https://github.com/myjnathan/MediaDesk/issues/51)、[#53](https://github.com/myjnathan/MediaDesk/issues/53)。未知项为模型权限与费用。

- V06-01 固定对照。现有示例不能证明真实模型按需调用工具。
- V06-02 在 `apps/desktop/src/main/creator-tools.ts + story-tools.ts` 对应边界完成。固定模型、资料、预算，对照轻量执行器和 SDK 或 Pi。分别输入需检索和禁止联网的题，生成中文图卡、英文纯文。
- V06-03 独立验收。实查工具记录、成品文件、取消与重开，禁网题无外传，中文局改不动英文。真实 API 需对应权限，缺失待验。
- V06-04 按统一约定交接，记录模型权限与费用的结论及未验项。

## U01 · 从首次启动进入统一工作台 · [#57](https://github.com/myjnathan/MediaDesk/issues/57)

WBS 10.1 · [J01/J05 · P5.2–4](../prd/information-architecture.md) · 桌面 · M · 依赖 [#54](https://github.com/myjnathan/MediaDesk/issues/54)，工具接入另需 V01。未知项为旧路由兼容。

- U01-01 固定对照。旧导航缺资料入口、切页丢上下文风险。
- U01-02 在 `apps/desktop/src/renderer-react/story/Studio.tsx` 对应边界完成。默认身份配置普通 API，四入口保留左侧对话，头像处理身份，右侧三模式切换。
- U01-03 独立验收。无需平台账号可开始。认证失败保留输入，窄窗可保存，切换资料和作品不丢草稿，键盘可操作。
- U01-04 按统一约定交接，记录旧路由兼容的结论及未验项。

## U02 · 授权文件夹、渐进 Wiki 与连续取材 · [#58](https://github.com/myjnathan/MediaDesk/issues/58)

WBS 3.1/4.1 · [J02/J08 · K0–3 · L01–06 · Q07](../prd/library/flows.md) · 资料 · L · 依赖 [#55](https://github.com/myjnathan/MediaDesk/issues/55)、[#57](https://github.com/myjnathan/MediaDesk/issues/57)。未知项为跨语检索与高成本媒体。

- U02-01 固定对照。旧资料迁移不等于支持真实目录原地引用。
- U02-02 在 `apps/desktop/src/main/creator-memory.ts + renderer-react` 对应边界完成。从 @ 和＋引用同一文件，手编影音说明，逐层 Wiki，第二次委托复用，演练外部替换。
- U02-03 独立验收。原件不动，来源可查，保护手改，撤权后原文和派生摘要停止召回，跨身份零泄露。
- U02-04 按统一约定交接，记录跨语检索与高成本媒体的结论及未验项。

## U03 · 从一个大纲保存小红书中文与英文 X 两版 · [#59](https://github.com/myjnathan/MediaDesk/issues/59)

WBS 7.1/9.2 · [J04–05/J07 · P01 · Q01–04](../prd/content-delivery.md) · 创作 · L · 依赖 [#52](https://github.com/myjnathan/MediaDesk/issues/52)、[#56](https://github.com/myjnathan/MediaDesk/issues/56)、[#57](https://github.com/myjnathan/MediaDesk/issues/57)、[#58](https://github.com/myjnathan/MediaDesk/issues/58)。未知项为真实模型质量波动。

- U03-01 [P] 固定对照。旧四页样稿不能证明英文原生改写或纯文字交付。
- U03-02 在 `apps/desktop/src/main/story-delivery.ts + renderer-react/story` 对应边界完成。同一授权资料生成独立中文图卡和英文 X，分别预览、局改、锁定、保存与重开。
- U03-03 独立验收。英文纯文字无需配图，图卡单读可懂，图内数字与来源一致，改中文标题不影响英文，断网保留原版。只验本地。
- U03-04 按统一约定交接，记录真实模型质量波动的结论及未验项。

## U04 · 关窗后按委托准备候选并恢复 · [#60](https://github.com/myjnathan/MediaDesk/issues/60)

WBS 2.3 · [J03/J08 · P5.5.5](../prd/agent-background.md) · 调度 · M · 依赖 [#53](https://github.com/myjnathan/MediaDesk/issues/53)、[#58](https://github.com/myjnathan/MediaDesk/issues/58)。未知项为本机唤醒条件。

- U04-01 [P] 固定对照。关窗与完全退出行为混淆。
- U04-02 在 `apps/desktop/src/main/electron-shell.ts + packages/core/src/schedule` 对应边界完成。授权一次后台取材，重复触发、暂停、撤权、退出重启分别留证。
- U04-03 独立验收。有效变化只通知一次，暂停无调用，退出停止，重启不重复扣费，不公开。
- U04-04 按统一约定交接，记录本机唤醒条件的结论及未验项。

## U05 · 从安装版独立验收首版完整任务 · [#61](https://github.com/myjnathan/MediaDesk/issues/61)

WBS 11.1 · [J01–09 · Q01–08 · T8](../prd/content-quality.md) · 独立验收 · L · 依赖 [#59](https://github.com/myjnathan/MediaDesk/issues/59)、[#60](https://github.com/myjnathan/MediaDesk/issues/60)。未知项为设备、独立评审与用户采用。

- U05-01 固定对照。组件通过不能证明整版可交付。
- U05-02 在 `acceptance/l0 + scripts/smoke-*.mjs` 对应边界完成。组合候选上重放双语、代码视频、部分交接失败，独立留样并复核安装与退回。
- U05-03 独立验收。另须 A02/A03/A06/A07/B01/B06 的首版能力证据。每题每版三次，逐次报告工程、规格、产品结论及补救耗时。未验不放行。
- U05-04 按统一约定交接，记录设备、独立评审与用户采用的结论及未验项。

## 专项承接

PRD 编号仅标识验收范围，不另领任务。当前任务和状态统一从 #50 进入。

| 工作包 | 承接的规格与约束 |
|---|---|
| U01 #57 | A02、A03、A06。V01 后验证侧页、受控工具、失焦交还、配置回滚。 |
| U02 #58 | A07。验证资料、迁移、身份隔离与沙箱。 |
| U03 #59 | A01、A04、B01、B06。非示例创作、单页改稿、代码视频独立解码与竖屏静默。 |
| U05 #61 | 独立组合验收。A05 和 A-E2E 另验真实草稿回读，缺许可保持待验，不阻塞双语本地交接。 |
| 后续 #50 | B02–05、C01、D01、E01。B04 先核对 PR #49，不重复派工。 |
