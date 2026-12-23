# Change: 撤权资料不得残留在确认重试快照

## Why

F25 待确认快照在用户手动移除/换附件时保留原资料文本以确保同目标重试，这不能覆盖撤销文件夹授权的语义。当前 `removeAttachedRefsForFolder` 只清 `attachedRefs`，`storyRetry.localText/refs` 仍保留已撤权原文；仅撤回一份会照常再发，唯一资料撤回后仍显示确认按钮可发送旧内容。撤权发生在模型在途时，失败返回还会从旧 `submittedRefs` 重新建立含撤权资料的待确认快照。必须在渲染层撤销动作中让受影响的待确认/在途回填失效，不能把撤权等同手动移除引用。

## What Changes

- AppState 增加单调 `attachmentRevocationEpoch`；`AttachedRef`/`StoryRefSnapshot` 增 `folderIds?: string[]`，引用文件记录其文件夹、专题 Wiki 记录 `topic.citations` 的依赖文件夹。`removeAttachedRefsForFolder(folderId)` 从 attached 与 pending.refs 移除直接 `lib:<folderId>/...`、`folderIds` 包含该文件夹的派生 Wiki，以及无法判定依赖的旧 `wiki:` 引用（保守失效）；按剩余原文本重算 `localText` 并重置 `storyRetryConfirmed:false`，剩余 0 时清空 `storyRetry`。
- `runStory` 提交时捕获 epoch；确认码 catch 若 epoch 已变化则不建立待确认快照，助手/错误文案改为“授权已变更，本次未建立可重试快照；请重新选择资料后再提交”，无无效确认按钮，确认重试不可重发旧资料。
- 手动移除引用、同 ID 文本更新与新加资料仍保留上一批的 id+原文本消费语义；撤权移除直接/派生引用但保留与该文件夹无依赖的引用。
- 新增红灯与回归：A+B 撤回 A 后仅留 B 且需重新勾选、重试 payload 仅 B；仅 A 撤回后清空且不可重试；在途撤权返回确认码不建立快照、提示明确且调用数不增加；派生 Wiki `[folder-a,folder-b]` 与 `[folder-b]` 及旧无依赖 Wiki 在撤 folder-a 后只保留 B 专题且需重新确认。更新 F25 flows/harness 文档及 PAI。

## Capabilities

### New Capabilities
- `story-retry-revoked-refs`: 文件夹撤权对待确认快照、勾选状态和在途失败回填的失效语义。

### Modified Capabilities

## Impact

仅改渲染器 AppState、store 撤权处理、故事 catch 与状态测试、F25 文档；不改后端撤销授权、模型请求、IPC 或平台边界。只验证本地模拟状态；真实账号授权/撤销回执仍外部待验。
