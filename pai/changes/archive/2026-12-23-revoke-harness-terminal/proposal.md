# Change: 撤权结算后取消 Harness 会话终态

## Why

撤权原先终止付费调用但只让 Harness 会话停在 blocked failed。终态不可恢复的意图应映射为 runtime.cancel。

## What Changes

- `runBackgroundDelegate` 在 abort/撤权结束并等待 runtime.run 后，reason=revoke 对非 completed/cancelled 会话调用 `runtime.cancel`。
- completed 结果不改写；检查点与真实worker取消先结算；resume 仍拒绝 revoked。

## Capabilities

### New Capabilities
- `revoke-harness-terminal`: 撤权将未完成 Harness 会话落为 cancelled 终态。

## Impact

仅后台撤权终态；暂停仍为可显式恢复的 blocked，story/UI direct cancel 未接。
