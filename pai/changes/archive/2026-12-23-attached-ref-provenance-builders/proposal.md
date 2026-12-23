# Change: 以纯构造器固化文件与 Wiki 引用出处

## Why

F25-R2 撤权安全逻辑依赖真实引用携带 `folderIds`，但现有测试只手工构造带字段的引用对象，未覆盖 `useLibrary.citeFile/citeTopic` 实际如何生成 ID、文本、来源与依赖集合。若 UI 钩子遗漏字段或文本处理漂移，撤权测试仍会假绿。需要把出处构造提取为可单测纯函数，并让真实 UI 只调用同一构造器。

## What Changes

- 新增 `ui/sources/attach-ref.ts`：`buildFileAttachedRef(file)` 生成 `lib:` ID、label、excerpt→note→name 回退并截断 1400 字符的 text、授权来源、`folderIds:[folder.id]`；`buildTopicAttachedRef(topic)` 生成 `wiki:` ID、概览/要点/我的观点并按 1400 截断文本、可用依据计数来源、全部 citations 的去重 `folderIds`（含离线依据依赖）。
- `useLibrary.citeFile/citeTopic` 改为直接调用两个纯构造器，不再内联重复逻辑；移除未使用的 `usableCount` 导入。
- 新增 `tests/attached-ref-provenance.test.ts` 先红灯缺失模块，覆盖文件摘要回退/截断/出处、专题文本/空项/离线计数/文件夹去重；保留 F25 状态与 Confirm 回归。
- 同步 F25 flows 出处构造验证与 Harness 文档；不改 IPC、模型请求或引用文本语义。

## Capabilities

### New Capabilities
- `attached-ref-provenance-builders`: 文件与派生 Wiki 引用的可测试纯构造路径及其出处字段契约。

### Modified Capabilities

## Impact

新增 28 行纯模块与 72 行测试，简化 `useLibrary.ts`（380 行）；只证明实际引用构造路径的字段与文本契约，不代表真实模型/平台验收。
