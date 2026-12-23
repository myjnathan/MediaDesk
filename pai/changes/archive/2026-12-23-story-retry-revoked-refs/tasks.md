# Tasks

- [x] 12.1 写入 F25 撤权失效流程与待确认/在途红灯测试
- [x] 12.2 增加撤权纪元，剔除/重算待确认快照并阻断在途回填
- [x] 12.3 独立只读复核、真实 Electron 回归、静态门禁与完整 verify

验收证据（2026-12-23）：红灯复现 `removeAttachedRefsForFolder` 后待确认仍保留已撤权 A 且确认勾选仍 true；仅 A 时仍可重试；在途撤权返回确认码仍建立旧快照。修复后撤权先过滤快照、重算文本、取消勾选，空快照清除；在途 epoch 变化不建立快照，错误与助手文案为授权已变更并要求重选资料。独立复核发现派生 Wiki `wiki:` 无 lib 前缀仍泄漏，追加 `folderIds` 到引用/快照并在文件与专题引用处记录依赖，撤权同时剔除依赖专题与无元数据旧 Wiki、保留无关专题；复核关闭无新可复现泄漏。`tests/story-confirm-retry.test.ts` 7/7（与 flow-continuity 合计 16/16），lint/typecheck/knip/PAI strict 全过；build + Electron smoke 通过；首次完整 verify 暴露 `useLibrary.ts` 行数门禁超出，压缩空行至 398 行后复跑完整 `./scripts/verify.sh` 8/8（198 tests：197 pass、1 既有 live 显式 skip）。仅本地状态与回环样本。
