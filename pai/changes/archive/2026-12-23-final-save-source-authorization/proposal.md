# Change: 主进程保存点在资料库锁内复核引用授权

## Why

上一轮仅在渲染器调用 `bilingual-save` 前检查撤权；若撤权恰在检查通过后、保存 IPC 已发出期间发生，作品仍可能由撤权资料生成并落盘。需要让主进程保存点做最终授权复核，并与资料库撤权共享同一把文件锁形成线性化顺序。

## What Changes

- 渲染器 `runStory` 提交时由 `storySubmissionFolderScope` 生成 `attachmentScope {folderIds, unscoped}`，仅在 `bilingual-save`（而非 `story-bilingual`）请求中于有依赖文件夹或 unscoped 时附带。
- 主进程 `composerWorks` 的 `bilingual-save` 解析严格范围结构；无 `attachmentScope` 的既有手动保存保持原样；unscoped 旧来源拒绝保存并提示重新选资料；明确 `folderIds` 时，在 `accountLocation(...,"library.json",accountId)` 上取与 `creatorLibrary` 相同的 `withLock`，锁内校验非撤销活动文件夹并调用 `saveBilingualDocument`。任一依赖撤销/不属于身份即抛错，返回 `EDIT_FAILED`，不写作品。
- 线性化：撤权先取得资料库锁 → 保存后进入锁时看到 revoked 且失败；保存先完成落盘 → 后续撤权生效，不回滚既有作品。渲染器预检查继续避免多余保存调用。
- 新增 2 项主进程测试（inactive/unscoped/revoked 拒绝、active/无 scope 兼容、锁排队先撤权阻止落盘且 list 0、完成保存后再撤权保留作品）及渲染器保存范围 payload 断言。

## Capabilities

### New Capabilities
- `final-save-source-authorization`: `bilingual-save` 主进程保存点的资料库锁内最终授权复核及线性化边界。

### Modified Capabilities

## Impact

改动 renderer state、主进程 composer 保存入口、测试与 F25/harness 文档；无撤销已保存作品或后端账号回执能力，不宣称真实外部验收。临时 /tmp 夹具测试只读原文件。
