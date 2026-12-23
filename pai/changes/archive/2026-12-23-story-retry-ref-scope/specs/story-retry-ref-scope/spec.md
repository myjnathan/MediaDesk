# story-retry-ref-scope Specification

## Purpose

Keep a confirmed story retry bound to the original goal/attachment while preserving references the user selected after the failure.

## ADDED Requirements

### Requirement: 提交和待确认快照记录每条引用的 ID 与原文本

故事提交 SHALL 在开始异步调用前记录本次参与提交的每条引用 `{id,text}` 与拼接文本快照；收到 `CONFIRM_RETRY_REQUIRED` 时 SHALL 将这些引用记录与目标、错误、拼接文本一起保存在 `storyRetry`。确认重试 MUST 使用该快照发送原目标与原文本，不得读取之后新增或替换的引用作为附件。

#### Scenario: 待确认保存引用快照

- **WHEN** 以资料 A 提交并收到 `CONFIRM_RETRY_REQUIRED`
- **THEN** `storyRetry` 保存 `{goal,message,localText:"原资料 A",refs:[{id:"ref-a",text:"原资料 A"}]}`，确认勾选保持未勾选

### Requirement: 成功只消费本次提交的引用

故事成功时 SHALL 仅从当前 `attachedRefs` 移除 `id` 与原 `text` 都与本次提交快照匹配的引用，保留用户之后新加或同 ID 已更新文本的引用；未提交的引用不得被删除。普通首次生成成功且引用未变时 SHALL 清空原引用，既有失败保留引用、新对话与身份切换清理保持有效。

#### Scenario: 待确认期间换入资料 B

- **WHEN** 以资料 A 提交收到确认码，移除 A 并加入 B，勾选后确认重试成功
- **THEN** 重试 payload 附件仍为 `原资料 A`，成功后当前 `attachedRefs` 保留 B，待确认与勾选清理

#### Scenario: 待确认期间在 A、B 基础上新增 C

- **WHEN** 以 A、B 提交收到确认码，随后追加 C 并确认重试成功
- **THEN** payload 仍含 `原资料 A\n\n原资料 B`，成功后只移除 A、B，当前引用保留 C

#### Scenario: 待确认期间同 ID 引用文本更新

- **WHEN** 以 `{id:"ref-same",text:"旧文本"}` 提交收到确认码，随后当前引用变为同 ID 的 `"新文本"` 并确认重试成功
- **THEN** payload 仍发送旧文本，成功后同 ID 新文本引用保留，不被旧确认删掉
