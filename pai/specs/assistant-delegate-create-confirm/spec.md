# Capability: assistant-delegate-create-confirm

## Purpose

Allow paid background-delegate creation from chat only after an unambiguous raw confirmation specifying all initiating choices.

## Requirements

### Requirement: 创建参数完整且无默认推断

解析 MUST 要求非空 bounded draftId、platform 仅 xiaohongshu/x、candidateAlerts 为布尔；非法/缺失 MUST 失败。
#### Scenario: 参数解析
- **WHEN** 输入合法 create 或 weibo/string alerts
- **THEN** 合法返回三字段；非法走未知决定失败

### Requirement: 模型输出不能代替原句确认

路由 MUST 先用三参数生成 `确认创建后台委托「主题」，平台小红书或X，候选提醒开启或关闭`，再与原始 message.trim 精确比较；不符 MUST 在宿主回调前失败。
#### Scenario: 弱请求和选项不符
- **WHEN** 用户普通请求或被模型改提醒开关而原句不符
- **THEN** create 回调0；精确原句才回调1并报告真实状态且不自动发布

### Requirement: 范围声明

文档 MUST 不宣称真实Electron聊天创建烟雾、真供应商或新打包验证。
#### Scenario: 边界核对
- **WHEN** 交付报告
- **THEN** 明示验证仅解析/路由/宿主接线与完整回归
