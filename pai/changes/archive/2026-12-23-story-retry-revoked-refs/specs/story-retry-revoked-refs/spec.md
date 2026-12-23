# story-retry-revoked-refs Specification

## Purpose

Ensure withdrawing a folder authorization cannot leave its captured library text available for a later confirmed model retry.

## ADDED Requirements

### Requirement: 撤权成功后剔除待确认快照中的对应文件夹引用

资料库来源的引用 SHALL 记录 `folderIds`：文件引用记录其所属文件夹，专题 Wiki 引用记录 `topic.citations` 涉及的文件夹；提交/待确认快照 SHALL 保留该依赖列表。当资料库撤权成功后调用 `removeAttachedRefsForFolder(folderId)`，store SHALL 从 `attachedRefs` 与 `storyRetry.refs` 移除直接 `lib:<folderId>/...`、`folderIds` 包含该文件夹的派生 Wiki，以及无法判定来源的旧 `wiki:` 引用（保守失效）；若有待确认引用被移除但仍有剩余 SHALL 按剩余快照顺序重算 `localText` 并将 `storyRetryConfirmed` 置 false；若引用清空 SHALL 将 `storyRetry` 置 null 且确认 false。手动移除引用 MUST 保持原快照语义不变。

#### Scenario: 多份引用只撤其中一份

- **WHEN** 待确认快照含 folder-a 的 A 与 folder-b 的 B，用户确认勾选后撤销 folder-a
- **THEN** `attachedRefs` 与 `storyRetry.refs` 仅剩 B，`localText` 为 B 原文，`storyRetryConfirmed=false`；再次直接重试零调用；重新勾选后重试 payload 原目标且附件仅 B，成功后清除待确认并消费 B

#### Scenario: 撤掉唯一引用

- **WHEN** 待确认快照仅有 folder-a 的 A，用户已勾选后撤销 folder-a
- **THEN** `attachedRefs=[]`、`storyRetry=null`、确认 false；重试不调用模型

#### Scenario: 撤权影响派生专题但保留无关专题

- **WHEN** 待确认快照含依赖 `[folder-a, folder-b]` 的专题、仅依赖 `[folder-b]` 的另一专题和无依赖元数据的旧 `wiki:` 引用，随后撤销 folder-a
- **THEN** 仅保留依赖 `[folder-b]` 的专题（含其 `folderIds`），重算文本为它的原文，取消确认勾选；重新勾选重试 payload 只含该专题文本，成功后清除

### Requirement: 在途请求遇到撤权不得回填旧快照

故事请求在途期间若发生文件夹撤权，后续返回确认码 MUST NOT 建立包含撤权原文本的 `storyRetry`；确认 false，界面错误/助手文案 SHALL 明示授权变更并提示重新选择资料，用户重试零新增调用。

#### Scenario: 模型返回前撤权

- **WHEN** 带 folder-a 资料 A 的故事请求在途，撤权 folder-a 后请求返回 `CONFIRM_RETRY_REQUIRED`
- **THEN** 不出现待确认快照或确认控件，错误及助手文案为授权已变更并要求重新提交，重试不调用模型

### Requirement: 不破坏既有确认重试与手动引用范围

撤权变更 MUST NOT 改变手动移除、更换、同 ID 更新文本与新增引用的 F25-R1 语义，也不得取消或编辑已保存作品；既有首次生成省略 `confirmRetry`、未知确认码快照与成功后只消费 `{id,text}` 匹配引用的回归 SHALL 保持通过。

#### Scenario: 既有范围回归

- **WHEN** 不撤销文件夹，仅手动换 A 为 B、A/B 基础上加 C 或同 ID 更新文本
- **THEN** 确认重试仍按提交快照发送原目标与原资料，成功后仅消费原 `{id,text}` 对，保留 B/C 与同 ID 新文本
