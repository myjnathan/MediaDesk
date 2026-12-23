# Change: 确认重试只消费原引用并保留新加资料

## Why

F25 确认重试已绑定原目标与原附件文本，但成功仍无条件 `attachedRefs: []`。如果用户在等待确认时移除 A、加入 B，确认重试发送 A 成功后却清掉 B；若保留 A 并新增 C，也会误清 C。引用是用户选定素材的长期资料，不能用旧恢复成功清掉新资料。

## What Changes

- `StoryRetryRequest` 保存提交时的 `refs: Array<{id,text}>`，与原有 `localText` 文本快照配对；`runStory` 接收原始 `{localText, refs}` 快照。
- 成功后仅从当前 `attachedRefs` 移除本次实际提交的每条 `{id,text}` 均匹配的引用，保留待确认期间新加或同 ID 已更新文本的资料；普通首次生成也按提交时快照消费，忙碌期间新加/更新的引用同样保留。
- 新增红灯测试覆盖 A→B、A/B→A/B/C 两种场景；原有直接成功、失败不清引用、新对话/身份切换与真实 Electron smoke 回归。
- 更新 F25 流程收口、Harness 架构说明与本 PAI 规格；不改 IPC、后端检查点或确认门禁。

## Capabilities

### New Capabilities
- `story-retry-ref-scope`: 故事提交/确认重试的引用消费范围与新增资料保留。

### Modified Capabilities

## Impact

仅修改渲染器状态类型、故事提交操作、单测和 F25 文档；确认重试仍只发送原目标与原件，不代表真实模型或平台验收。
