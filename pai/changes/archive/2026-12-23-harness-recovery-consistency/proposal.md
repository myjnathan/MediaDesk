# Change: 修复 Harness 与计费检查点恢复一致性

## Why

跨层审查发现两项可复现缺陷：故事生成在 Harness 完成事件落盘前先清计费检查点，完成写失败后再次提交会直接重跑付费模型；后台委托公开 `resume()` 重排 Harness 后仍被旧 unknown/pending 检查点拦住，导致 Harness 虚假 running、委托无法恢复。两处都应在不重复扣费的前提下使显式恢复真正可达。

## What Changes

- 故事成功路径改为先 `await harness.complete(...)`（持久追加 completed）再同步清理计费检查点；完成写入失败时保留原检查点/所有 runId，后续自动提交在未确认前被 Harness 与检查点共同阻断。
- 为“completed 日志已写但检查点尚未清理”的崩溃窗口增加确定性后续会话：`openForRun` 沿 `runId` 的 `:next:1..64` 查找首个非 completed 会话，缺失则创建；已阻塞/运行中的下一会话继续复用，不覆盖历史 completed。
- 后台委托仅在 `explicitResume` 时把对应 unknown/pending 检查点落为已知 cancelled（保留 runId），随后启动新操作；自动重启仍将 pending 标 unknown 并停止，损坏日志仍先失败不改检查点。公开 `resume(id)` 不再需要手工 clear 检查点。
- 更新 `docs/architecture/harness.md` 与 `docs/prd/flows.md` 的失败顺序/恢复边界；新增红灯测试覆盖完成写失败零自动重放、completed 未清理轮换、公开 resume 恢复。

## Capabilities

### New Capabilities
- `harness-recovery-consistency`: Harness 日志与旧计费检查点之间的持久化顺序、显式恢复与跨层阻断一致性。

### Modified Capabilities

## Impact

修改 `story-bilingual.ts`、`story-harness.ts`、`background-delegate-runtime.ts` 及恢复测试/规格文档；不更改 UI、IPC 字段、计费策略或验收等级。
