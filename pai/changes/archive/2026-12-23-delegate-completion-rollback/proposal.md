# Change: 后台委托完成状态写盘失败回滚

## Why

`#complete` 在保存前已经把内存记录改成 completed 并设置 alertPending；save 抛错后 runtime catch 调用 `#stop`，后者因状态已非 active 不改字段却仍更新时间并保存，结果把失败代码的 completed+pending 静默写盘，本次不投递提醒也不向用户报错。

## What Changes

- `#complete` 保存前捕获原 status/updatedAt/lastError/alertPending；写入抛错时完整恢复并重抛。
- runtime catch 随后调用 stop 时记录仍为 active，得以保存 stopped + lastError；进程内不投递也不误报完成。
- 重启恢复走既有 Harness/检查点 done 复用与候选投影回填，再正常完成并补发一次提醒，零 runner 重跑。
- 新 boundary 集成测试包装真实 MemoryStorage 令首次 completed 写盘抛错，先红灯 actual completed 预期 stopped；修复后 relax 全链通过。

## Capabilities

### New Capabilities
- `delegate-completion-rollback`: 完成状态持久化失败的事务式内存回滚和重启恢复一致性。

### Modified Capabilities

## Impact

改 `#complete` 写盘异常分支及测试/文档；不改变成功完成、提醒 outbox、正常停止或 Harness 语义。仅本地存储异常注入证据，不代表真实磁盘损坏或平台提醒结果。
