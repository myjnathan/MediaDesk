# Change: 后台恢复与重排由 HarnessRuntime 控制

## Why

H4-R1 只迁走 queued 派发，打开会话、遗留 running 规范化、显式重排和旧 done 迁移仍由 `DelegateHarnessJournal` 手工 append，生产 still 保留两种状态机写路径。第二切片删除这些写 API，把恢复/创建/重排统一交真实 `HarnessRuntime`，同时保证未知不自动重放和旧检查点安全复用。

## What Changes

- `DelegateHarnessJournal` 只保留稳定会话 ID、`createRuntime` 与 `openForRuntime`：先 `runtime.recover`，缺失才 `runtime.createSession`，创建竞态 exists 再 recover；不再暴露 `openForRun/start/complete/fail/markReused`。
- `runBackgroundDelegate` 仅消费 runtime snapshot；cached done 时若 Harness blocked 且步骤 unknown/failed，经 `runtime.requeueStep(...,{confirm:true})` 后由 runtime 派发 adapter；adapter 见 cached done 直接返回 `{reusedFromCheckpoint:true}`，不触碰真实 runner。
- 未知/待确认检查点仍阻断自动；显式 resume 先取消旧 checkpoint 再对 blocked 步骤调用 runtime.requeueStep；普通 queued 继续 runtime.run。
- 测试夹具改为原生会话事件，新增控制 API spy 验证 recover/createSession、自动不 requeue、显式 requeue 和恢复结果。

## Capabilities

### New Capabilities
- `delegate-runtime-control`: 后台委托会话创建、恢复、显式确认与旧 done 复用统一经运行时控制 API。

### Modified Capabilities

## Impact

改后台 journal/runtime、测试与文档；无计费检查点格式、提醒或 UI 变化。实际研究/模型仍主进程 host adapter；故事迁移、生产 worker/主机能力桥与桌面状态留后续。
