# harness-recovery-consistency Specification

## Purpose

Keep Harness lifecycle durability and legacy billing checkpoints consistent so write failures never silently authorize paid replay and explicit recovery works through public service APIs.

## ADDED Requirements

### Requirement: 先持久化 Harness complete 再清计费检查点

故事生成成功路径 SHALL 先追加并持久化 Harness `step.completed`，成功后才 `clear` 对应 `StoryCheckpointStore` 条目。完成事件写入失败时 SHALL 保留原检查点与 runId，后续未确认自动提交 MUST 在模型调用前阻断；只有显式 `confirmRetry` 可在同一恢复会话中重排。若 completed 已落盘而检查点未清理，后续打开 SHALL 使用确定性 `runId:next:N` 找到或创建首个非 completed 会话，保留历史 complete 日志且不永久卡死。

#### Scenario: 完成事件单次写失败

- **WHEN** 故事生成两次模型调用成功返回后，Harness 持久化 `step.completed` 首次写失败
- **THEN** 返回失败且检查点仍存在；再次自动提交不增加模型调用数（保持 2）；`confirmRetry:true` 后同恢复会话追加 requeue/start/complete，成功清理检查点，调用总数为 4

#### Scenario: completed 已写但检查点清理前崩溃

- **WHEN** 同一 `runId` 的 base 会话已 completed，调用 `beginStoryHarness` 重新开始
- **THEN** 使用 `storyHarnessSessionId(key,account,"runId:next:1")` 创建/复用后续会话；若它是 known failed，可同会话 requeue/complete；base 历史保持 completed

### Requirement: 后台公开显式恢复可确认旧未知/待定检查点

后台委托显式 `resume(id)` SHALL 在打开/重排 Harness 后把当前步骤仍为 unknown/pending 的检查点按 opId 落为已知 cancelled 并继续执行；自动启动/退出恢复 MUST 保持非显式策略，不得重放未知调用，且损坏 Harness 日志 MUST 先失败。重复失败 SHALL 重新记录 unknown 并停止，而非留下虚假 running。

#### Scenario: 未知 draft 后公开 resume 无需手工清理

- **WHEN** draft 首次抛超时使检查点 unknown、Harness blocked、委托 stopped，自动重启不再执行；随后调用公开 `resume(id)`
- **THEN** 不手工清检查点即可再次调用 draft（第二次成功则 completed，事件为 unknown→requeued→started→completed）；若第二次仍失败则再次停止并保持未知，不处于虚假 running

#### Scenario: 损坏日志仍先阻断

- **WHEN** 委托 Harness 会话文件为 `{corrupt` 且显式恢复
- **THEN** 在 runner 调用前失败，损坏字节保持不变
