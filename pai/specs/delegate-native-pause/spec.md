# Capability: delegate-native-pause

## Purpose

Map reversible background delegate pause to actual Harness pause and resume transitions without discarding paid in-flight results.

## Requirements

### Requirement: 暂停写原生 paused 且不中止在途 worker

Service pause MUST transition business paused and append native session.paused when session exists; it MUST NOT abort the in-flight run. Early pause before session creation MUST be applied by runtime entry. An already-started worker MAY read paused delegate and settle known result.
#### Scenario: 最终步骤在暂停后完成
- **WHEN** draft worker gate blocks, service.pause returns, then worker releases
- **THEN** native snapshot paused while worker alive; abort未发生；draft checkpoint done；不会因暂停重复调用

### Requirement: 显式恢复先 resumed 再继续

Resume MUST transition business active and call native runtime.resume for paused snapshot before continuing. Already settled steps MUST NOT replay; business completes after final stored results.
#### Scenario: 暂停后恢复
- **WHEN** service.resume called after paused worker settled
- **THEN** 显式 resumed，steps调用次数不增，业务与 native终态 completed

### Requirement: 撤权仍取消原生会话

Revoke MUST retain abort and cancel paused/existing native session, including no-active-run case.
#### Scenario: 撤权回归
- **WHEN** 既有撤权/观察/恢复测试执行
- **THEN** revoked终态和 cancelled native保持

### Requirement: 范围声明

文档 MUST 明示暂停不保证立即停止正在进行的计费请求，界面仍仅显示业务 paused，真实供应商与新打包未验。
#### Scenario: 边界核对
- **WHEN** 报告交付
- **THEN** 不宣称真供应商立即中止或新安装版验收
