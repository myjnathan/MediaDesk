# Tasks

- [x] 18.1 更新 F25 保存点授权流程并写主进程/渲染器红灯测试
- [x] 18.2 保存请求附带范围，主进程在资料库锁内校验并落盘
- [x] 18.3 独立只读复核、静态门禁、真实 Electron 回归与完整 verify

验收证据（2026-12-23）：新增 `tests/bilingual-save-source-scope.test.ts` 先红灯（inactive folder 与排队 revoke 后 save 原均返回 ok true）；实现 renderer `storySubmissionFolderScope` 并仅把 `attachmentScope` 放 `bilingual-save`，主进程 `parseSaveAttachmentScope`+`saveWithAttachmentScope` 在 `accountLocation(...library.json,accountId)` 与 creatorLibrary 同一 withLock 内校验活动 folder 并落盘，unscoped/异常拒绝。现有手动无 scope 保持兼容；`tests/story-confirm-retry.test.ts` 成功保存断言范围 `{folderIds:["folder-b"],unscoped:false}`。测试覆盖无 scope/active 保存可、inactive/unscoped/revoked 拒绝、持锁排入 revoke 先于 save 时 list=0、保存完成后 revoke 保留作品；目标 23/23 pass（含 confirm/flow/provenance）、tsc/lint/knip/PAI strict 通过。独立只读复核确认共享锁、范围校验和两种顺序，未发现新可复现缺陷；边界为直接 IPC 省略 scope 的兼容路径（非实际 renderer）。最终完整 verify 以本轮结果为准。
