# Change: 按提交引用依赖精确失效在途结果与待确认

## Why

Round17 独立复核确认两个撤权范围缺陷：`runStory` 成功返回后只检查账号 epoch，携带撤权资料的在途生成仍调用 `bilingual-save` 并展示已保存；同时全局 `attachmentRevocationEpoch` 使撤销无关文件夹也会错误作废仍授权的待确认重试。需要按提交引用实际依赖的文件夹与提交时 epoch 精确判断，且成功结果返回在撤权之后时丢弃，不保存。

## What Changes

- 新增纯 `state/ref-scope.ts`：`storyRefFolderScope` 合并 `folderIds` 与 `lib:` ID 所属 folder（缺依赖旧 `wiki:`/畸形 lib 标 unscoped；显式空 `folderIds` 的无关 ref 不误依赖）；`invalidatedByRevocation` 对 unscoped 检查任意撤权 epoch 变化，对 scoped 查 `revokedFolderEpochs[folderId] > startEpoch`。
- AppState 增 `revokedFolderEpochs: Record<string,number>`；store 撤权递增全局序号并记录该 folder 最后撤权序号，过滤 attached/pending 复用 scope；新对话/身份重置清撤权账本与序号。
- `runStory` 提交捕获 epoch；故事成功返回后在 `bilingual-save` 前若提交引用已受撤权影响，则丢弃结果（不保存、不设 doc、不显示成功，追加“在途结果未保存”错误/助手提示）；确认码 catch 同样按提交引用受影响才改授权提示、不建快照。
- 无关撤权保留合法待确认与成功保存；旧 unscoped 引用仍按任意撤权保守失效。新增先红灯两测试覆盖在途成功撤权与无关撤权，定向 21/21。
- 同步 F25 flows 与 harness 文档及 PAI；保存调用已发出后的极小竞态记录为未覆盖边界，不冒充阻止已开始 IPC 的保存。

## Capabilities

### New Capabilities
- `story-revocation-scope`: 提交引用文件夹依赖的精确撤权失效及在途成功结果丢弃。

### Modified Capabilities

## Impact

仅改渲染器状态/纯 scope 模块与测试、文档；不新增后端授权或撤回已保存作品接口，真实账号撤权回执仍外待验。
