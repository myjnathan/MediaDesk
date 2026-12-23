# delegate-recovery-reused-checkpoint Specification

## Purpose

Allow a background delegate to finish automatically using an already completed paid checkpoint when the Harness session was left running/blocked before its completion event, without reopening automatic replay for unknown or pending results.

## ADDED Requirements

### Requirement: 已确认 done 的检查点在 Harness 遗留 running 被规范为 unknown 后可安全复用

当后台委托重启时对应步骤检查点为 `done`，而 Harness 会话因遗留 `running` 被 `openForRun` 转为 blocked/unknown 或 failed，`DelegateHarnessJournal.markReused` SHALL 先对当前步骤追加 `step.requeued`，再记录运行中和 `step.completed` 复用结果；后续步骤 SHALL 携带已保存的 prior context 继续执行，委托最终 completed。

#### Scenario: 崩溃于 checkpoint done 与 Harness complete 之间

- **WHEN** 持久化 active delegate、research checkpoint done、Harness session 仅记录 research `step.started` 后应用重启
- **THEN** `resumeOnLaunch` 不调用 research runner，仅调用 draft；最终 delegate completed、session completed、两步 completed、research result 标记 `reusedFromCheckpoint: true`

### Requirement: 不放开未知或待确认检查点的自动重放

只有调用方读到检查点为 `done` 才能进入复用重排；`unknown/pending` SHALL 保持原自动阻断、显式 resume 才重排语义。Session 非 blocked 或步骤已完成时 MUST 保持原事件序列，不额外 requeue。

#### Scenario: 现有恢复语义回归

- **WHEN** 运行现有后台 Harness 回归：未知 draft 重启、显式恢复、暂停已知取消、损坏日志、结果提交期间退出
- **THEN** 各用例保持通过，未知/待确认不增加自动 runner 调用
