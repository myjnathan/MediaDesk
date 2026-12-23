# delegate-alert-outbox Specification

## Purpose

Make completed background candidate notifications recoverable after adapter failure while respecting mute, revoke, account isolation and stable-id duplicate suppression.

## ADDED Requirements

### Requirement: 候选提醒以持久待投递状态补偿

完成时 SHALL 仅持久 `alertPending`，不预写 `alertedAt`。通知抛错必须保留 pending 不写 alertedAt；后续 `resumeOnLaunch` SHALL 补发一次，不重跑 research/draft runner，并在调用成功后记录 `alertedAt`、清除 pending、更新 updatedAt。

#### Scenario: 通知通道首次失败，下次启动送达

- **WHEN** 委托完成且 notify 首次抛错，随后新服务 resumeOnLaunch 且 notify 成功
- **THEN** 首次后状态 completed、候选保留、alertPending=true、alertedAt undefined；第二次 delivered 1 次且 id=background-delegate:<id>、正文含候选标题；三次启动不重复、runner 总调用仍2

### Requirement: 静音、撤权或身份切换在通知前提交则取消

调用 notify 前 MUST 在服务锁内重新校验 completed、candidateAlerts、alertPending、无 alertedAt、记录账户及当前账号；静音 false 或撤权 MUST 清 pending，使最终校验阻止投递。投递与取消共享锁线性化。

#### Scenario: 投递等待期间静音

- **WHEN** 待投递完成记录在第二次账号检查处等待，用户调用 setCandidateAlerts(false) 提交并清 pending 后放行
- **THEN** notify 调用 0 次，list 返回 alertPending undefined

### Requirement: 确认写盘失败必须回滚内存并保持稳定提醒 ID

notify 成功后若确认保存抛错，服务 MUST 恢复记录原 alertedAt/alertPending/updatedAt 并报告错误，磁盘保持 pending；重试 MUST 使用相同 `DelegateAlert.id`。生产适配器 SHALL 传递该 id 并按 id 去重，测试适配器以同一 id 验证重试只展示一次；未启用系统通知时适配器 MUST 抛错而非假成功。跨进程外部送达与本地确认之间的崩溃窗口保留为至少一次投递边界。

#### Scenario: 确认失败后重试

- **WHEN** 首次 notify 成功但确认写盘抛错，随后新服务重试且保存成功
- **THEN** 首次服务 list 仍 pending/无 alertedAt、磁盘同；第二次 notifyCalls=2 但适配器 delivered=1、最终 pending 清除且 alertedAt 写入
