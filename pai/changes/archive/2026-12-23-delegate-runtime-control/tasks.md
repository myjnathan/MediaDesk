# Tasks

- [x] 2.1 H4-R2 flows 与移除手动 append 的会话适配器
- [x] 2.2 reopen/recover/explicit requeue/done 复用全部走 runtime 控制 API
- [x] 2.3 独立只读复核、定向/完整回归、真实 Electron 与状态更新

证据（2026-12-23）：`DelegateHarnessJournal` 删除 openForRun/start/complete/fail/markReused，生产只经 `runtime.recover`（缺则 createSession、exists 竞态再 recover）与注入 adapter；adapter发现cached done立即返回 `{reusedFromCheckpoint:true}` 不调用真实runner。`runBackgroundDelegate` 仅用runtime snapshot；done+blocked unknown/failed 或显式resume才 requeueStep，unknown/pending自动阻断原样。新增 orchestration spy 覆盖真实 recover/createSession/requeueStep/run：自动重启无requeue，显式恢复只requeue draft一次并completed。原始事件夹具改直接 HarnessSession，不调用已删生产API；定向37/37、tsc/lint/knip、PAI strict25/25、真实Electron smoke与完整 `./scripts/verify.sh` 8/8（218 tests：217 pass、1 既有 live 显式 skip）通过；独立只读复核确认单写者、竞态、旧done复用与投影、自动阻断无新反例。
