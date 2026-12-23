# Capability: assistant-works-list

## Purpose

Let the model select a host-controlled read-only saved-works query without starting story generation.

## Requirements

### Requirement: 只读作品查询由宿主执行

模型 MUST 只能输出受控 works.list 决定；宿主 SHALL 调用既有本机作品列表，不得生成、修改或保存作品，不得触发故事模型。
#### Scenario: 查询已有与空列表
- **WHEN** 模型选择 works.list 且本机列表为空或含多个作品
- **THEN** 回答来自真实列表；空列表明确无作品，列表仅摘要数量与最多十个标题，故事调用为零

### Requirement: 列表不可用不伪造结果

列表失败或返回非数组 MUST 明确失败，MUST NOT 假装查询成功或退回故事生成。
#### Scenario: 存储失败
- **WHEN** 宿主列表回调抛出错误
- **THEN** 路由失败并保留错误信息，不产生作品事实

### Requirement: 声明能力边界

本切片 MUST 只宣称 story.generate 与 works.list；其他接口、真实模型与安装版 Computer Use 验收仍列为未验。
#### Scenario: 范围核对
- **WHEN** 检查路由提示词、测试与状态
- **THEN** 未声明其他接口已开放
