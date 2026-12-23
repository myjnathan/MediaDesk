# Tasks

- [x] 1.1 写入 Harness 接入 Loop、第一切片 flows 与 PAI Change
- [x] 1.2 让 HarnessRuntime 支持显式 host runner，后台 queued 步骤改由 runtime.run 驱动并保留检查点
- [x] 1.3 独立只读复核、定向与完整回归、真实 Electron/打包验证

证据（2026-12-23）：Loop 设计与自动 Skills 路由落盘 `docs/factory/agents/harness-integration-loop.md`，新建持续 Goal。`HarnessRuntimeOptions.workerEntry` 在有显式 runner 时可省，两者均缺抛 `HARNESS_WORKER_REQUIRED`；`DelegateHarnessJournal.createRuntime` 将真实存储注入 runtime。`runBackgroundDelegate` queued 步骤不再手工 start/complete/fail，由 `runtime.run(session.id,{signal})` 派发，host adapter 保留真实 runner、计费 checkpoint、未知/取消/账号/stale 分类、投影与提醒。新增 `delegate-runtime-orchestration.test.ts` 用生产服务并拦截真实 `HarnessRuntime.prototype.run`（调用原实现）证明一次实际 runtime 调度、同派生 session id、research→draft 与 prior context；核心加 host-runner/缺 provider 构造测试。结构基线 `apps/` 无 HarnessRuntime 引用，迁移后真实路径已调用；定向 orchestration1+background-harness6+recovery8+lifecycle10+core9+docs2=36/36、tsc/lint/knip、PAI strict 24/24、真实 Electron smoke 与完整 `./scripts/verify.sh` 8/8（217 tests：216 pass、1 既有 live 显式 skip）通过。独立只读复核关闭，无新可复现缺陷；残余边界：旧 open/reconciliation 尚未迁 control API、故事未迁、实际模型/检索仍主进程 host adapter，生产 worker/能力桥待后续切片。
