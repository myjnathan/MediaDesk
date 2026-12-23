# Change: 故事生成显示真实 Harness 状态

## Why
故事 busy 文案此前只有本地初始状态。H4-R8 把活动故事的真实 Harness 会话投影给渲染器。

## What Changes
- storyTools handler 暴露只读 status，按 activeKey/account/runId 读取真实 HarnessSession，返回状态、步骤、unknown 或安全 unavailable code。
- workHandlers 路由 story-status；渲染器 busy 时每 400ms 查询，展示 Harness 总状态与步骤，busy 结束/stale 自停。

## Capabilities

### New Capabilities
- `story-observable-status`: 故事生成期间显示真实 Harness 状态。

## Impact
只读观测，不增加故事直接控制；尚未迁故事生产 worker。
