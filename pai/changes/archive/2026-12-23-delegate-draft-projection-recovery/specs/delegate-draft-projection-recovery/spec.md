# delegate-draft-projection-recovery Specification

## Purpose

Ensure completed or reused background draft results always reappear in the delegate's candidate projection after restart, so completion status, visible title/summary and notifications agree with persisted Harness/checkpoint results.

## ADDED Requirements

### Requirement: 恢复已完成 Harness draft 时幂等回填候选投影

恢复流程发现 Harness draft 已 completed 时 SHALL 不重调 runner；若 `step.result` 含字符串 candidateTitle/candidateSummary（或兼容 marker 且 done 检查点含 context/notice），MUST 在继续/完成委托前用 `applyResult` 回填委托记录。

#### Scenario: Harness complete 后、记录更新前崩溃

- **WHEN** research 与 draft 已按真实日志完成，draft 结果有候选标题/摘要，但持久委托记录仍无这些字段
- **THEN** 重启 runner 调用 0 次、委托 completed、candidateTitle/candidateSummary 与结果一致

### Requirement: 复用 done draft 检查点时回填候选投影

当 draft 检查点为 done 且 Harness 因中断 blocked/unknown 时，`markReused` SHALL 记录复用并随后从检查点 `context/notice` 回填委托候选标题/摘要，再继续完成；research 复用 MUST NOT 写候选字段。

#### Scenario: blocked Harness 的 draft done 检查点复用

- **WHEN** research/draft 检查点均 done，Harness draft 为未知阻塞
- **THEN** 重启零 runner 调用、draft safe requeue 复用标记、委托 completed 且回填“检查点里的候选标题/摘要”

### Requirement: 不改变未知门禁与正常路径

未知/待确认检查点仍先阻断自动恢复；正常执行路径仍 journal.complete 后 applyResult。回填 MUST 幂等，不覆盖为空，并继续使用既有 applyResult trim/长度约束。

#### Scenario: 既有后台回归

- **WHEN** 运行恢复、暂停/继续、未知阻断、损坏日志、生命周期与 SQLite 重启用例
- **THEN** 全部保持通过
