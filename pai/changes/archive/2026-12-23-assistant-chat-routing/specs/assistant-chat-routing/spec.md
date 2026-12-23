# assistant-chat-routing Specification

## Purpose

Allow ordinary conversation in the left input while the model decides whether to invoke the currently allowlisted story workflow.

## ADDED Requirements

### Requirement: 普通聊天直接回答且零业务调用

模型选择 reply 时 SHALL 直接返回文本；系统 MUST NOT 调用故事 handler、创建检查点或保存作品。

#### Scenario: 普通知识问答

- **WHEN** 用户询问隐喻是什么且受控模型返回 reply
- **THEN** 返回助手文本，workflow 调用次数为 0

### Requirement: 只有合法受控决定能触发故事能力

模型 MUST 输出合法 JSON；story.generate MUST 带非空目标。未知动作、空回答和畸形 JSON SHALL 失败且不触发故事。

#### Scenario: 合法故事与非法决定

- **WHEN** 模型返回 story.generate 或返回未知动作/无效 JSON
- **THEN** 合法故事只收到提取目标；非法决定 workflow 调用为 0

### Requirement: 路由工作流保留原始类型化错误

被调用故事失败时系统 MUST 以原始错误码返回，MUST NOT 包装为成功故事载荷；渲染器 SHALL 继续既有确认重试处理。

#### Scenario: 未确认付费重试

- **WHEN** 故事返回 CONFIRM_RETRY_REQUIRED
- **THEN** 路由返回同码失败而不是成功嵌套对象，现有故事确认回归通过

### Requirement: 范围声明

本切片 MUST 只开放 story.generate；其他业务 API、真实模型稳定性与新构建 CUA 实测 MUST 明确列为未验。

#### Scenario: 能力边界

- **WHEN** 检查路由提示词与交付说明
- **THEN** 明示只开放故事生成，不能宣称整套接口已接
