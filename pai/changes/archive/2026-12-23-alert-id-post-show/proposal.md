# Change: 通知 ID 展示成功后占用与撤权原子清理

## Why

生产通知适配器在 `Notification.show()` 前把稳定 id 记入去重 Set；若构造或 show 同步抛错，服务虽然保留 alertPending，下一次同进程重试却命中 Set 被当作成功，确认 alertedAt 后永久丢提醒。另 `revoke` 先保存 revoked 再二次锁清 pending，返回的克隆与二次落盘之间存在陈旧 pending。

## What Changes

- 抽出 `desktop-notification.ts::createDesktopNotifier({disabled,supported,show})`：仅在实际 show 正常返回后加入稳定 ID 并裁到 256；disabled 不探测不展示，unsupported 抛错不占 ID。
- `electron-shell.ts` 以该通知器装配真实 `Notification` 构造/展示；Scheduler 无 ID 行为保持。
- `BackgroundDelegateService.revoke` 在同一 `#transition` mutate 中同时 `status=revoked` 与 `delete alertPending`，一次保存，返回克隆与持久状态一致。
- 新 `tests/desktop-alert-adapter.test.ts` 2 项及 boundary revoke 精确测试，先红灯复现 show 抛错后重试未展示与 revoke 返回 pending=true。

## Capabilities

### New Capabilities
- `alert-id-post-show`: 通知稳定 ID 成功占位、失败不毒化，撤权原子清除待提醒。

### Modified Capabilities

## Impact

改通知适配器、主进程装配、撤权状态转换与测试；仍属进程内去重，跨重启 exactly-once 依赖外部按稳定 id 幂等；未验证真实 OS 通知展示或平台回执。
