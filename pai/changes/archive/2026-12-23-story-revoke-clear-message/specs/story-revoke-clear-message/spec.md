# story-revoke-clear-message Specification

## Purpose

Keep user-visible error copy consistent when a folder revocation invalidates the entire pending story retry.

## ADDED Requirements

### Requirement: 全量撤权清除分组时更新仍匹配旧错误的提示

当撤权移除待确认快照的全部引用时，store SHALL 清除 `storyRetry` 与确认勾选；若当前 `error` 等于旧 `pending.message`，SHALL 将 `error` 及末尾文本等于旧消息的 assistant 消息更新为授权已变更、原待确认目标已失效、要求重新选择资料后提交的提示；当前错误已变化 MUST 保持不动。部分撤权仍保留其余引用时 MUST 保持可重新确认的待确认分组与旧错误匹配。

#### Scenario: 撤掉唯一待确认引用

- **WHEN** 仅依赖 folder-a 的待确认故事已勾选，随后撤销 folder-a
- **THEN** attached 与 storyRetry 清空，确认 false，error 与尾部 assistant 均含“授权已变更”；点击重试不调用模型

#### Scenario: 部分撤权不受影响

- **WHEN** 从 A(folder-a)+B(folder-b) 只撤 folder-a
- **THEN** 保留 B 快照且重算文本、确认 false，旧确认消息仍与 error 匹配，重新勾选后只发送 B

#### Scenario: 旧错误已被其他操作替换

- **WHEN** 全量撤权时当前 error 已不是 pending.message
- **THEN** 不清/覆盖该更新的 error，仅清空失效快照与确认状态
