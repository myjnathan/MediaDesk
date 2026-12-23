# Change: 补齐故事未知结果的渲染器显式确认重试入口

## Why

后端已要求 `confirmRetry:true` 才能重排未知计费结果，但创作页只有错误文字：普通重发被挡住后，用户没有可勾选的核对确认或确认重试按钮，真实界面无法完成安全恢复。需要结构化错误码与显式、默认关闭的重试确认控件，并且只在勾选点击后重发同一目标。

## What Changes

- IPC 新增 `CONFIRM_RETRY_REQUIRED`：`storyTools` 对 unknown/pending 检查点门禁、异常落为 unknown 的 catch 以及打开阻塞/崩溃窗口 Harness 会话（`HARNESS_SESSION_BLOCKED`）返回该码；`harness.complete` 写失败先将当前操作落 unknown 再以 `completion` 错误暴露等待确认；既有已知错误与 64 个 completed 会话的轮换耗尽（`HARNESS_SESSION_HISTORY_LIMIT`）仍为 `EDIT_FAILED`。
- AppState 新增 `storyRetry {goal,message,localText?}` 与 `storyRetryConfirmed`，操作新增 `retryStoryGeneration()` / `setStoryRetryConfirmed()`；普通 `generateBilingual` 不带 `confirmRetry`，捕获确认码时保存目标、错误与原附件文本快照并默认未勾选，其他错误清除待确认。重试始终按快照发送原目标与原附件，即使期间移除/换入别的资料。
- `ConversationPane` 展示 `role=group`「确认重试生成」：未勾选禁用「确认重试」，勾选后点击才调用同一目标并附带 `confirmRetry:true`，不重复追加用户气泡；成功后清理待确认并保存作品。新对话/身份切换清理状态。
- 新增 `tests/story-confirm-retry.test.ts` L1，扩展 `scripts/smoke-recovery.mjs` 真实 Electron：SIGKILL 重启未知阻断后检查禁用/勾选/确认重试、请求重新发生、保存新作品且原作品保留，保留禁用态、勾选态与成功截图；更新 flows F25、Harness 文档与 PAI。

## Capabilities

### New Capabilities
- `story-confirm-retry-entry`: 故事未知结果的显式确认重试调用契约、界面门禁、状态清理与真实 Electron 验收。

### Modified Capabilities

## Impact

修改 IPC 错误枚举/默认文案、故事工具错误码、渲染器状态/操作/对话界面与测试脚本；不改变故事提示词、模型请求、检查点策略、平台权限或提交/推送边界。仅使用本地回环模型样本证明恢复交互，不代表真实模型或平台账号验收。
