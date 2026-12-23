# Capability: assistant-tasks-list

## Purpose

Let AI choose a host-controlled read-only view of real scheduled tasks and reminders.

## Requirements

### Requirement: 模型只选择动作，宿主读取当前账号真实任务

模型 MUST 只能输出 tasks.list；宿主 SHALL 调用注入的真实任务服务。回答 MUST 基于实际结果，展示数量与限定条目标题、业务状态、计划时间；不得创建、完成、删除或启动故事生成。
#### Scenario: 空和非空任务
- **WHEN** 模型选择 tasks.list 且宿主返回空数组或一条 scheduled 任务
- **THEN** 回答准确报告无任务或真实数量/标题/状态/时间，故事调用零

### Requirement: 缺失绑定或非法结果明确失败

缺失宿主回调或非数组响应 MUST 失败，不得伪造空任务或回落故事。
#### Scenario: 未接宿主
- **WHEN** tasks.list 被选择但没有 executeTasksList
- **THEN** 返回任务查询能力尚未接入，不调用故事

### Requirement: 范围如实声明

文档 MUST 只声明 story.generate 与 works.list/delegates.list/tasks.list 为可选能力；真实模型、写操作、其他接口及安装版 CUA 仍未验。
#### Scenario: 边界核对
- **WHEN** 检查提示词、测试与状态
- **THEN** 不宣称任务控制或整套 API 已完成
