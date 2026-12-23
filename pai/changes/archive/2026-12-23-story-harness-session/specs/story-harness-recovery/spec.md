# story-harness-recovery Specification

## Purpose

Bind each real story-generation execution to a durable, replayable Harness session while preserving the existing paid-call idempotency, cancellation and explicit retry semantics.

## ADDED Requirements

### Requirement: 一次生成任务绑定稳定 Harness 会话与步骤日志

每次故事生成 SHALL 在启动外部检索或模型调用前，基于检查点 key、创作账号与持久 `runId` 打开或创建 Harness 会话；同一次生成任务的多次操作与重试 SHALL 保持相同 `runId`/会话 ID，成功清理检查点后下一次生成 SHALL 使用新 `runId`/新会话。会话 SHALL 只有一个 `bilingual` 步骤；成功路径 SHALL 记录 `session.created`、`step.started`、`step.completed` 并以 `completed` 结束，步骤结果只记录页数与帖数计数，不记录原始目标、草稿标题或模型原文。

#### Scenario: 连续两次成功生成

- **WHEN** 同一目标经真实 `storyTools` 连续成功生成两次，且两次之间的多次模型操作共享第一次检查点
- **THEN** 第一次生成的所有操作使用同一 `runId`，会话事件为 created/started/completed 且结果 `{pages:4, posts:1}`；成功后检查点清理，第二次取得不同 `runId` 与不同会话并再次完成

#### Scenario: 旧测试替身不提供完整异步存储

- **WHEN** 调用方只提供不完整的只读/局部存储替身
- **THEN** 旧故事流程与检查点语义保持可用且不写 Harness；正式完整 StorageDriver（SQLite、Memory）下必须启用日志

### Requirement: 已知失败和用户停止可按新提交重排同一会话

用户停止、草稿丢弃、画面/格式检查失败或确定的上游失败 SHALL 记录 `step.failed` 且 `unknown=false`（分别使用 `STORY_CANCELLED`、`STORY_DISCARDED`、`STORY_FAILED`）。草稿因手改或取消被丢弃时 SHALL 把仍为 pending 的旧检查点落定为 cancelled（或保持已取消/已完成状态），不得留作未知计费阻塞。后续正常提交 SHALL 在同一 `runId` 会话中追加 `step.requeued` 与新 `step.started`，无需 `confirmRetry`，成功后完成。

#### Scenario: 画面结构连续失败后再次生成

- **WHEN** 首次生成三次模型尝试均返回无法通过结构检查的内容，随后用户直接再次提交同一目标
- **THEN** 首次记录 created/started/failed，错误 `STORY_FAILED` 且 unknown=false、会话 blocked；再次提交追加 requeued/started/completed，复用同一 runId 并成功

#### Scenario: 模型在途时用户停止

- **WHEN** 首次模型调用挂起，用户调用 `story-stop` 中止请求后再次正常提交
- **THEN** 首次记录 `STORY_CANCELLED` 且 unknown=false，检查点保持 cancelled；再次提交无需确认即在同会话 requeued/started 并完成

#### Scenario: 模型在途时手改导致草稿丢弃

- **WHEN** 首次模型调用挂起，期间写入 `recordManualEdit`，模型随后返回有效四页 JSON 但候选因修订已变被丢弃
- **THEN** 返回“结果已丢弃”，Harness 记录 `STORY_DISCARDED` 且 unknown=false；旧 pending 检查点落为 cancelled；再次正常提交无需 `confirmRetry`，同会话 requeued/started/completed 成功

### Requirement: 未知结果、遗留 running 与损坏日志不得自动重放

模型在途异常导致检查点未知时 SHALL 追加 `step.unknown`、`unknown=true`、错误码 `STORY_UNKNOWN` 并阻塞会话；重新打开持久化存储后的自动重试 SHALL 在调用模型前停止且不追加新事件，只有显式 `confirmRetry` 才在同一会话追加 `step.requeued` 后继续。打开会话发现遗留 `running` 步骤 SHALL 先规范化为 `HARNESS_INTERRUPTED` 的 `step.unknown` 并阻塞；非法/损坏 Harness 日志 SHALL 在无检索/模型调用时失败并保持损坏字节原样。

#### Scenario: 未知失败跨 SQLite 重开

- **WHEN** 模型请求抛出网络错误使检查点unknown，关闭并重新打开 SQLite 存储后先自动重试，再以 `confirmRetry:true` 提交
- **THEN** 自动重试不增加模型调用数、会话保持 created/started/unknown 与 blocked；显式确认后追加 requeued/started/completed 并清理检查点

#### Scenario: 遗留 running 与损坏文件

- **WHEN** 持久会话已有 `running` 步骤后被重新打开，或目标会话文件内容为 `{corrupt`
- **THEN** 前者追加 HARNESS_INTERRUPTED 的 step.unknown 并拒绝非显式重排，显式恢复后可完成；后者在模型调用前失败且读取到的损坏字节仍为 `{corrupt`
