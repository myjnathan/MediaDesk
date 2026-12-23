# Tasks

- [x] 16.1 更新 F25 精确撤权流程并新增在途成功/无关撤权红灯测试
- [x] 16.2 增加按文件夹撤权账本与 scope 检查，丢弃相关在途成功并按提交引用判确认
- [x] 16.3 独立只读复核、静态门禁、真实 Electron smoke 与完整 verify

验收证据（2026-12-23）：红灯一复现在途 A 成功返回前撤 folder-a 仍调 `bilingual-save`（saves=1）；红灯二复现待确认 B 时撤无关 folder-a 后 `storyRetry.refs=undefined` 被错误取消。修复为 `ref-scope.ts` scope 合并 folderIds/lib ID、无依赖旧 wiki/畸形 lib 保守 unscoped，AppState `revokedFolderEpochs` 按 folder 记最后撤权 epoch；成功保存前丢弃受影响提交（不调 save/doc，不显示成功，提示“在途结果未保存”），确认码按提交引用精确判断；新会话/身份重置清账本及序号。目标 confirm+flow+provenance 21/21、tsc/lint/knip/PAI strict 通过。独立只读复核两项原缺陷关闭，确认未发现反例；残余边界为撤权发生在检查后 `bilingual-save` IPC 已发出期间的竞态（尚无保存后回滚协议），不宣称覆盖。真实 Electron `smoke-recovery` 扩展待确认撤权场景通过；完整 verify 以本次最终结果为准。
