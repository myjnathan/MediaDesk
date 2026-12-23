# Capability: assistant-delegate-control

## Purpose

Let the chat AI perform only explicit, reversible pause/resume of one uniquely named current-account delegate.

## Requirements

### Requirement: 仅可逆且明确主题

模型 SHALL 只能选择 delegates.pause 或 delegates.resume 并带非空 draftId；空主题、撤权、创建与未知动作 MUST 被拒绝。
#### Scenario: 合法与非法决定
- **WHEN** 模型输出 pause 带主题或 revoke/空主题
- **THEN** 前者解析截断120；后者未知决定失败

### Requirement: 宿主唯一匹配当前账号并按状态调用既有服务

宿主 MUST 仅在 active 暂停、paused/stopped 继续；无匹配、同名多个或状态变化 MUST 明确失败，MUST NOT 批量修改。
#### Scenario: 路由控制
- **WHEN** 模型选 pause/resume 且宿主回调返回真实 draftId/status
- **THEN** 回调收到对应动作与标题，故事调用0，摘要说明请求与真实状态/等待当前步骤

### Requirement: 范围如实声明

报告 MUST 明示未验证真实聊天驱动委托的 Electron 烟雾、真实供应商或新打包。
#### Scenario: 边界核对
- **WHEN** 总结交付
- **THEN** 仅宣称受控单测与完整构建验证
