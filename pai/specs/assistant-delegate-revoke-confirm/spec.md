# Capability: assistant-delegate-revoke-confirm

## Purpose

Allow AI revoke only when the user independently and exactly confirms the target delegate.

## Requirements

### Requirement: 模型输出不能独自触发撤权

路线 MUST 在 executeDelegateControl 前核验原始用户 message.trim() 精确等于 `确认撤权后台委托「draftId」`；不同标题或弱措辞 MUST 在回调前失败。
#### Scenario: 强弱确认对照
- **WHEN** 模型返回 revoke 而原句是“请撤权”、错误标题或精确确认
- **THEN** 前两者回调0且错误；精确同标题回调1并显示 revoked 摘要

### Requirement: 宿主限制状态并走既有撤权

目标 MUST 按标题唯一且排除已revoked；允许 active/paused/stopped/completed，调用既有撤销且不得改写已完成原生历史。
#### Scenario: 完成委托撤权
- **WHEN** 真实 Electron 中先暂停、继续、保存完成，再原句确认撤权
- **THEN** 业务 revoked，原生 completed 保持不可改写

### Requirement: 范围声明

报告 MUST 仅声明本地测试/Electron和受控模型，不宣称真实供应商/新打包已验证。
#### Scenario: 边界
- **WHEN** 交付总结
- **THEN** 明示未验项
