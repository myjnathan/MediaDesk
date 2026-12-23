# Change: 后台 Harness 中断后复用已完成检查点

## Why

后台委托在 `StoryCheckpointStore.resolveOperation` 已写入 `done`、但 Harness `step.completed` 尚未落盘之间崩溃时，重启 `openForRun` 会把遗留 running 规范为 unknown/blocked。随后运行时发现旧检查点 `done` 并调用 `DelegateHarnessJournal.markReused`，但该方法直接 append `step.started`，在 blocked/running 状态机上失败，委托被停止并显示错误，明明已保存的昂贵结果无法自动复用，只能人工恢复。

## What Changes

- `DelegateHarnessJournal.markReused` 在复用前检查 session snapshot：仅当 session 为 blocked 且对应 step 为 unknown/failed 时，先追加 `step.requeued`，再按原流程追加 `step.started(sync-...)` 与 `step.completed(result: reusedFromCheckpoint)`。
- 此重排只发生在服务端确认该步检查点 `peekWithoutExpiry` 为 `done` 的调用路径；unknown/pending 检查点仍按原规则阻止自动启动，不存在自动重放模型/检索。
- 新增 `tests/background-recovery-boundary.test.ts` 红灯：active delegate + research done + Harness started 无 complete，`resumeOnLaunch` 修复前 runner calls=[] 且委托 stopped；修复后仅 runner `draft`、带旧 context、委托/会话 completed 且 research result 为复用标记。
- F25 无关；同步后台 Harness 文档与 flows H2-R1，保留运行中主体不在 OS/Node worker 沙箱的既有边界。

## Capabilities

### New Capabilities
- `delegate-recovery-reused-checkpoint`: 后台完成检查点与 Harness 完成事件之间中断后的安全复用恢复。

### Modified Capabilities

## Impact

只改后台 `DelegateHarnessJournal.markReused`、新增 62 行测试与文档；不改 core Harness 状态机、模型/检索调用、真实 worker 隔离或跨进程锁边界。
