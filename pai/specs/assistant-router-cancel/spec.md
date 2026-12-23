# Capability: assistant-router-cancel

## Purpose

Allow users to stop an in-flight router model request without marking it uncertain or running later workflows with a stale response.

## Requirements

### Requirement: stop 取消在途路由并记 cancelled

workHandlers SHALL 将 story-stop 传播到活动路由 AbortController；信号 MUST 到达模型请求。取消后路由操作 MUST 标 cancelled，且返回明确 EDIT_FAILED 停止消息，不得标 unknown 或要求付费确认。
#### Scenario: 请求中取消
- **WHEN** guardedAssistantCompletion 等待模型且信号中止
- **THEN** 检查点 cancelled，不进入 unknown；之后同消息普通操作可创建新 op

### Requirement: 取消后响应和后续能力均被丢弃

模型在停止后才返回时 MUST 丢弃，MUST NOT 调用故事、作品、任务或委托回调。并发路由 MUST 在开始前拒绝。
#### Scenario: 模型晚到
- **WHEN** complete 在返回前触发 abort 并返回 story.generate
- **THEN** 抛 EDIT_FAILED，故事和只读能力调用均为零

### Requirement: 范围如实声明

测试 MUST 区分确定性单测与真实供应商/新打包证据；后者未完成时文档 SHALL 明示。
#### Scenario: 边界
- **WHEN** 查看交付报告
- **THEN** 不宣称真实网络中断或新安装版已验
