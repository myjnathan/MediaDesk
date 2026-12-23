# story-revocation-scope Specification

## Purpose

Make revocation invalidation precise to submitted attachment dependencies so revoked material cannot be saved from a later in-flight result while unrelated authorized work stays usable.

## ADDED Requirements

### Requirement: 在途故事成功结果遇到相关撤权必须丢弃且不保存

`runStory` SHALL 记录提交时撤权序号与提交引用。故事成功返回后、调用 `bilingual-save` 前，若任一提交引用依赖的文件夹自提交后撤权（无依赖旧 Wiki/畸形 lib 为任意撤权），MUST 不保存、不设置成功 doc、清 busy/待确认，并写入“引用资料授权已变更，本次在途结果未保存；请重新选择资料后再提交。”错误及尾部 assistant。无关文件夹撤权 MUST NOT 丢弃仍授权提交的成功保存。

#### Scenario: 在途成功返回前撤权

- **WHEN** 带 folder-a 引用启动故事，请求未返回时撤权 folder-a，让故事成功返回
- **THEN** 不调用 `bilingual-save`，`doc` 保持 null，busy false，错误/助手提示在途结果未保存，无待确认快照

#### Scenario: 无关撤权保持保存

- **WHEN** folder-b 引用重试在途时撤销 folder-c，随后成功返回
- **THEN** 仍保存作品、错误清空、成功消费 B 引用

### Requirement: 确认码失效仅作用于受撤权影响的提交依赖

确认码 catch SHALL 使用提交引用的精确撤权检查决定是否不建立待确认；仅无关 folder 被撤时 MUST 保留原待确认 refs、可重新勾选并重试。

#### Scenario: 待确认期间撤销无关文件夹

- **WHEN** folder-b 专题引用请求在途时撤销 folder-a，再返回 `CONFIRM_RETRY_REQUIRED`
- **THEN** `storyRetry.refs` 仍为 B、error 保持未知提示、confirmed false；重新勾选重试可成功

#### Scenario: 提交依赖被撤销

- **WHEN** 提交引用依赖 folder-a（或旧无依赖 wiki/畸形 lib），请求在途期间发生相关或任意撤权后返回确认码
- **THEN** 不建立该提交的待确认快照，提示授权已变更、需重新选择资料

### Requirement: 撤权账本与作用域解析

store SHALL 按 folder 记录最后撤权序号并保留全局序号用于保守引用；`storyRefFolderScope` SHALL 合并 `folderIds` 与 lib ID 所属文件夹，显式空依赖的无关引用不误报，无元数据 wiki/畸形 lib 视为 unscoped；新对话/身份重置 SHALL 清空账本与序号且旧请求受账号 stale 保护。

#### Scenario: 引用范围与重置

- **WHEN** ref 为 lib:folder-a/x 或 folderIds=[a,b] 或旧 wiki 无 folderIds 或 web 无依赖
- **THEN** 依赖分别为 {a}、{a,b}、unscoped、empty；无关撤权仅使 unscoped 失效
