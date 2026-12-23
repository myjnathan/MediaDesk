# Tasks

- [x] 20.1 flows H2-R2 与两条红灯：completed 后投影丢失、done blocked draft 复用丢投影
- [x] 20.2 恢复 completed/reused draft 时从结果或检查点幂等 applyResult
- [x] 20.3 独立只读复核、全后台回归、静态门禁与完整 verify

验收证据（2026-12-23）：新增两条红灯测试（Harness research+draft completed 但 record 无候选；done draft 检查点+Harness blocked 复用），修复前 candidateTitle undefined。实现 `savedDraftProjection`/`checkpointDraftProjection`：draft 已完成时优先从 Harness result 回填，只有 marker/无字段且 done 检查点时回退 context→title、notice→summary；cached done `markReused` 后同样回填；均通过 host.update applyResult 幂等更新。红灯转绿，boundary3 + background-harness6 + background-lifecycle10 =19/19 pass、tsc/lint 通过；独立只读复核确认完成窗口、marker 回退、research 不误写、提醒使用恢复标题，无新反例。最终静态/PAI/完整 verify 以本轮结果为准。
