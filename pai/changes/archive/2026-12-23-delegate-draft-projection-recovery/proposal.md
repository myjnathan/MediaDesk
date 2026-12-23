# Change: 后台 draft 恢复回填候选标题与摘要

## Why

后台 draft 的 Harness `step.completed` 已持久化，但 `applyResult` 尚未写入委托记录时中断；或 draft 检查点已 `done` 而 Harness 因中断被 blocked 后 `markReused`。重启恢复继续跳过/复用步骤且不重调 runner，却未回填 `candidateTitle/candidateSummary`，最终委托显示 completed、日志保留结果，但列表与提醒退回 `draftId` 标题并丢摘要。

## What Changes

- `background-delegate-runtime.ts` 增加 `savedDraftProjection`（Harness 已完成 draft step.result 中含候选字符串）与 `checkpointDraftProjection`（`context→candidateTitle`、`notice→candidateSummary`）。
- 恢复发现某步 Harness 已 completed：若为 draft，优先从保存 result 取投影；若只有复用 marker 或旧结果缺字段且检查点仍为 done，则从检查点回填。随后 `host.update` 调用既有 `applyResult` 幂等 trim/截断写入记录再继续。
- cached `done` 路径 `markReused` 成功后同样为 draft 从检查点回填。Research 不写候选字段；未知/待确认门禁、正常执行路径、completed 会话复用语义不变。
- 新增两条红灯测试（completed-before-projection 与 blocked done-checkpoint reuse），F25 无关。

## Capabilities

### New Capabilities
- `delegate-draft-projection-recovery`: 后台 draft 已完成/复用时幂等回填委托候选投影。

### Modified Capabilities

## Impact

改主进程后台恢复 runtime、测试与 H2/R2 文档；不重跑模型/检索、不改 Harness 核心状态机或 UI，提醒标题/摘要继续消费既有委托字段。仅本地集成证据，不代表真实模型提醒或平台验收。
