# Tasks

- [x] 19.1 flows H2-R1 与红灯测试：done 检查点 + Harness running 重启失败
- [x] 19.2 markReused 在 blocked/unknown 或 failed 时先安全 requeue 再复用记录
- [x] 19.3 独立只读复核、后台回归、静态门禁与完整 verify

验收证据（2026-12-23）：新增 `tests/background-recovery-boundary.test.ts` 红灯：active delegate+research checkpoint done+Harness 仅 step.started，`resumeOnLaunch` 修复前 runner calls=[] 且委托被停。修复 `DelegateHarnessJournal.markReused` 仅当 snapshot blocked 且当前 step unknown/failed 时先 `step.requeued`，再 started/completed 写 reusedFromCheckpoint；调用方仅在检查点 `done` 分支进入，unknown/pending 自动重放门禁未放宽。修复后仅 runner draft、带旧 context，delegate/session completed。新测1 + 既有 background-harness 6 =7/7，tsc/lint 通过；独立只读复核关闭无新反例。完整 verify 与 PAI strict 以本轮最终结果为准。
