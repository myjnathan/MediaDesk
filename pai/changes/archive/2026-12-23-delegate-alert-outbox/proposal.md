# Change: 后台候选提醒持久待投递、取消竞态与确认回滚

## Why

后台候选完成时曾先写 `alertedAt` 再锁外发送提醒。通知抛错、应用退出或崩溃后，该候选已被标记提醒却从未送达，且重启不补发。初版待投递修复又暴露两反例：锁外等待期间静音/撤权/账号切换可能无法阻止即将发送；通知已调用但确认写盘失败时，内存误清 pending，重启会重复通知而生产适配器未消费稳定提醒 ID。

## What Changes

- `BackgroundDelegate.alertPending?` 持久待投递；`DelegateAlert.id` 为稳定 `background-delegate:<delegateId>`。完成只置 pending，不预写 `alertedAt`。
- `#deliverAlert` 在最终 `#lock` 内重新校验账户/状态/开关/待投递/未提醒及当前账号，锁内 `await notify`；成功后写 `alertedAt`、清 pending；notify 失败保留 pending 并报错。
- 确认保存抛错回滚内存的 `alertedAt/alertPending/updatedAt`，磁盘仍待投递；下次启动再次用同一 id，由适配器去重。生产 `electron-shell` 透传 id、非测试环境不支持通知抛错、进程内以稳定 id 去重（最多256）。
- `resumeOnLaunch` 启动活跃委托同时补发已完成待投递提醒；静音 false/撤权清 pending，旧记录不追溯提醒。新增提供者失败补发、并发静音取消、确认保存失败回滚+适配器去重三组集成测试。

## Capabilities

### New Capabilities
- `delegate-alert-outbox`: 后台候选提醒的持久待投递、启动补偿、静音/撤权竞态与稳定 ID 去重确认。

### Modified Capabilities

## Impact

改后台委托模型、服务、主进程通知装配与测试；无 runner 重跑、无新 UI 控件、无真实 OS 通知送达保证。`alerts` 为至少一次投递配合稳定 ID，跨进程崩溃/确认落盘失败窗口仍可能与外部通知重复，需外部按 id 幂等；不代表真实模型/平台回执。
