# harness-observable-status Specification

## Purpose

Expose persisted Harness progress in the desktop task list without letting a missing or corrupt session break delegate management.

## ADDED Requirements

### Requirement: 任务页状态来自真实 Harness 会话

`delegate-list` SHALL 返回只读 `harness` 观测：真实总状态、步骤 title/status/attempts 与 unknown；renderer MUST 显示中文总状态和步骤状态，并在运行中刷新。

#### Scenario: 运行到完成

- **WHEN** 真实服务 gated runner 正在 research，随后放行完成 draft
- **THEN** 首次观测 Harness running、research running attempts1、draft queued；完成后两步 completed，文案与真实快照一致

### Requirement: 缺失与损坏日志安全降级

缺失会话 MUST 为 null；损坏日志 MUST 返回 unavailable code、保留原字节，MUST NOT 让委托列表整体失败或泄露原始错误消息。

#### Scenario: 损坏会话

- **WHEN** Harness 会话文件被写成 `{corrupt` 后读取委托观测
- **THEN** status 为 null、unavailable 为 HARNESS_CORRUPT_LOG、文件字节不变、UI 文案明确不可读

### Requirement: 只读观测不冒充直接控制面

本切片 SHALL 只显示和轮询状态；暂停/恢复/撤权继续走既有委托业务操作，不得宣称已提供 Harness 原生控制或故事状态 UI。

#### Scenario: 范围核对

- **WHEN** 检查任务页和 IPC
- **THEN** 没有新增 Harness direct pause/resume/cancel 接口，文档明确只读范围
