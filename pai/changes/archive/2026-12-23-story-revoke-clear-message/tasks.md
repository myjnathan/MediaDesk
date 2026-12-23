# Tasks

- [x] 14.1 更新 F25 流程并先补全量撤权错误/助手提示红灯
- [x] 14.2 全量撤权在错误仍匹配旧消息时替换 error 与尾部 assistant
- [x] 14.3 独立只读复核、静态门禁、build/Electron 回归与完整 verify

验收证据（2026-12-23）：红灯确认唯一待确认引用撤权后 `storyRetry=null` 但 error/尾部 assistant 仍是“核对模型用量后明确选择重试”。修复后仅当 `error===pending.message` 时同步替换 error 与尾部匹配 assistant 为“引用资料授权已变更，原待确认目标已失效；请重新选择资料后再提交。”，错误已被其他操作替换则保持不动。独立只读复核关闭（16/16，无新反例）；新增错误替换保护断言后 story-confirm-retry 8/8、与 flow/provenance 合计 19/19；lint/typecheck/knip/PAI strict、build+真实 Electron `smoke-recovery` 通过；完整 verify 以本次最终结果为准。仅本地状态与回环样本。
