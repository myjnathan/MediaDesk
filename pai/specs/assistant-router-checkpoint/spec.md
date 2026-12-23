# Capability: assistant-router-checkpoint

## Purpose

Prevent uncertain router model calls from being automatically billed again while preserving story confirmation and fresh intentional questions.

## Requirements

### Requirement: 路由与故事共享唯一检查点实例

工作协调器 SHALL 只创建一个 StoryCheckpointStore 并同时提供给故事与路由；路由键 MUST 使用独立 assistant-router 前缀和账号范围哈希，不得与故事目标键冲突。
#### Scenario: 共享存储
- **WHEN** workHandlers 初始化故事工具与路由
- **THEN** 两者使用同一实例，路由条目带独立前缀；未配置 deps 时从同一 storage 创建一次

### Requirement: 未知路由结果须明确确认

路由模型抛出异常时 MUST 将本次操作标 unknown；后续同消息同账号未确认 MUST 在发出模型请求前返回 CONFIRM_RETRY_REQUIRED。明确确认后 SHALL 取消旧操作并只新建一次，故事确认参数可继续传给真正故事流程。
#### Scenario: 网络异常后确认重试
- **WHEN** 第一次 guardedAssistantCompletion 抛错，随后未确认或明确确认重试
- **THEN** 条目为 unknown；未确认拒绝且无新调用；确认后新 op 成功一次并标 done

### Requirement: 已完成不是永久答案缓存

成功完成后的相同问题再次主动提交 MUST 允许新建操作并调用模型；不得直接复用旧回答或永久拦截。
#### Scenario: 主动重复提问
- **WHEN** 路由条目已 done 后再次 acquire
- **THEN** 返回新 opId，可再次调用并保持 done

### Requirement: 范围如实声明

本切片未提供路由取消令牌、真实供应商验证或重新打包证明，文档 MUST 明示。
#### Scenario: 边界核对
- **WHEN** 检查交付说明
- **THEN** 明确取消传播与真实模型仍为未验项
