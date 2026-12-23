# final-save-source-authorization Specification

## Purpose

Prevent a story save that was already dispatched from persisting material whose folder authorization has since been revoked, by checking and writing under the same library lock.

## ADDED Requirements

### Requirement: 渲染器随保存请求传递精确附件授权范围

故事存在依赖文件夹或 unscoped 引用时，`bilingual-save` payload SHALL 包含 `attachmentScope {folderIds:string[], unscoped:boolean}`；范围 SHALL 合并提交引用的文件夹依赖并去除重复；普通故事请求与无依赖/web 引用、无 scope 的既有手动保存 MUST 保持原形状。

#### Scenario: 保存携带范围

- **WHEN** 重试成功保存一个 folder-b 专题引用
- **THEN** `bilingual-save` 的 `attachmentScope` 为 `{folderIds:["folder-b"],unscoped:false}`，且 `story-bilingual` 请求无该字段

### Requirement: 主进程在同一资料库锁内校验授权并落盘

`bilingual-save` 收到 scope 时，unscoped MUST 拒绝；明确依赖 MUST 在 `accountLocation(dataDir,"library.json",accountId)` 锁内读取活动授权（非 revoked），任一依赖不活动 MUST 抛错不写作品；全部活动才在同一锁内保存。无 scope 保存和不存在依赖空集 MUST 兼容既有行为；无效 scope payload 返回 EDIT_FAILED。

#### Scenario: 非活动或已撤销范围

- **WHEN** 保存携带不存在 folderIds、旧 unscoped、或已 revoke 的 folderIds
- **THEN** 返回失败并提示撤销授权/无法核对来源，作品列表不增加

#### Scenario: 锁排队顺序

- **WHEN** 测试持有资料库锁，先排入真实 revoke 再把带该 folder 的 `bilingual-save` 排入，释放锁
- **THEN** revoke 先完成，保存看到 revoked 失败且 `bilingual-list` 为 0；另一次保存先完成后 revoke 不删除其已保存作品
