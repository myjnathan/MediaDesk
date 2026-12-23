# Tasks

- [x] 10.1 先写 F25 无头状态红灯测试与流程序列
- [x] 10.2 增加结构化确认码、渲染器待确认状态/操作与显式确认控件
- [x] 10.3 扩展真实 Electron SIGKILL 恢复 E2E，检查禁用/勾选/成功截图
- [x] 10.4 静态门禁、完整 verify 与独立只读复核

验收证据（2026-12-23）：先写 `tests/story-confirm-retry.test.ts` 红灯（旧 store 无待确认状态/操作）；新增结构化 `CONFIRM_RETRY_REQUIRED`，`storyTools` 对 unknown/pending、异常落 unknown、Harness 阻塞崩溃窗口返回确认码；Harness 完成写失败先 markUnknown 再返回确认码，历史 completed 轮换上限单独为已知错误；待确认保存目标/错误/原附件 `localText` 快照，更换当前引用为 B 后确认重试仍发 A。真实 Electron `smoke-recovery` 经 SIGKILL 重启后验证阻断、未勾选禁用、勾选可用、点击后同目标重发并保存新作品（原作品修订不变、用户气泡不重复）；1280×840 禁用/勾选/成功截图已查看，缩短确认文案后单行清晰。独立只读复核两轮指出“完成写失败无确认码”“附件切换改变重试目标”“历史轮换耗尽误映射确认”均已修复关闭。定向 12/12；lint/typecheck/knip/PAI strict、完整 verify 8/8（193 tests：192 pass、1 既有 live skip）。仅本地回环模型样本，不代表真实模型/账号验收。
