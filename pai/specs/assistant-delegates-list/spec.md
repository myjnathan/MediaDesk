# Capability: assistant-delegates-list

## Purpose

Let the model choose a host-controlled read-only query of real background delegates.

## Requirements

### Requirement: 模型只选择只读动作，宿主查询真实服务

模型 MUST 只能输出 delegates.list；宿主 SHALL 调用已注入的真实列表服务。回答 MUST 来自真实记录，空列表明确无委托；不得触发故事、模型故事工具或任何业务状态修改。
#### Scenario: 空列表与非空状态摘要
- **WHEN** 模型选择 delegates.list，宿主返回空数组或含 active/revoked 的记录
- **THEN** 回答为空提示或真实数量/前10目标与业务状态，故事与修改调用为零

### Requirement: 缺失能力或非法结果不伪造

宿主回调缺失或返回非数组 MUST 明确失败，MUST NOT 返回成功摘要。
#### Scenario: 无宿主绑定
- **WHEN** 路由选择 delegates.list 但没有宿主查询回调
- **THEN** 报告能力尚未接入，不调用故事

### Requirement: 范围声明

文档 MUST 说明仅只读查询，不宣称 AI 能暂停/继续/撤权或调用其他未开放接口。
#### Scenario: 能力边界
- **WHEN** 核对路由提示词和交付记录
- **THEN** 只声明 story.generate、works.list、delegates.list；真实模型与安装版 CUA 仍未验
