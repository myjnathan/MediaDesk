# Change: 故事生成接入 Harness 会话日志与恢复

## Why

后台委托已写 Harness 会话，但真实故事生成路径仍只有旧 `StoryCheckpointStore` 的操作级状态，没有一条可按一次生成任务重放的生命周期日志。需要在保留原计费幂等、取消、确认重试和隐私拦截的前提下，把每次故事执行绑定到持久 Harness 会话，记录开始、完成、已知失败与未知结果，并让同一失败任务只在安全条件下恢复。

## What Changes

- `StoryCheckpointStore` 新增跨操作稳定的 `runId`：同一次生成任务的多次模型尝试保持相同，成功清理后下一次生成取得新值；旧持久化条目缺少该字段时在下次操作生成。
- 新增 `apps/desktop/src/main/story-harness.ts`：按 `accountId + checkpoint key + runId` 派生稳定会话 ID，创建/加载只有一个 `bilingual` 步骤的 Harness 会话，管理 started/completed/failed/unknown 事件；打开时把遗留 `running` 规范化为 `unknown`，阻塞的未知结果只有显式 `confirmRetry` 才重排，已知失败可由下一次正常提交重排。
- `storyTools` 传入 `confirmRetry` 意图；`story-bilingual` 在外部调用前开始 Harness 步骤：成功先清理旧操作检查点再追加脱敏计数结果（页数/帖数）；停止/丢弃/已知失败分别记 `STORY_CANCELLED`/`STORY_DISCARDED`/`STORY_FAILED` 且 `unknown=false`；丢弃时还取消尚为 pending 的检查点，避免下一次正常提交被误判为未知计费；模型在途异常记 `STORY_UNKNOWN` 且 `unknown=true`；损坏日志或写入失败在外部调用前停止且保留原损坏字节。
- Harness 日志仅保存哈希前缀目标、通用错误和页/帖计数，不写原始目标、草稿标题或模型原文；旧 `StoryCheckpointStore` 继续承担计费幂等。
- 新增 `tests/story-harness.test.ts` 覆盖成功日志与 runId 轮换、已知布局失败重排、SQLite 重开后的未知结果阻断与显式恢复、用户停止后的同会话继续、遗留 running 与损坏日志；更新 `docs/architecture/harness.md` 与 `docs/prd/flows.md` H3。

## Capabilities

### New Capabilities
- `story-harness-recovery`: 单次故事生成的稳定 Harness 会话、日志事件顺序、已知/未知失败区分与显式恢复边界。

### Modified Capabilities

## Impact

影响 `story-checkpoint.ts`（追加 runId 与 `CheckpointOperation` 字段）、`story-bilingual.ts`、`story-tools.ts`，新增 `story-harness.ts` 与测试；不改变页面、IPC 请求字段、模型提示词、检索策略、平台授权或验收等级。故事执行仍在主进程内，不等于经过 worker/OS 沙箱。
