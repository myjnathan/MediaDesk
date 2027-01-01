# M46 技术与执行计划

基线 `main` = `29af560d47e3ab619049226a40144805ae311d2c`。Claude Code 单工位写入与自测，Antigravity 只读审查与独立验收（严禁代改产品代码）。每切片最多两轮返修；回退至 `29af560d47` 无破坏性迁移。

## 模块与接口边界

1. **`apps/desktop/src/cycle-queue-engine.ts`**（新模块）：
   - `runCycleQueueOp(stateDir, project, scope, request)`：基于 Zod 严格校验全部操作：`status`、`configure`、`enqueue`、`tick`、`approve-hero`、`pause`、`resume`、`retry`、`takeover`、`cancel`、`revoke-consent`、`recover`。
   - 持久化文件名 = `sha256(project + '|' + scope).slice(0, 32) + '.json'`，原子写临时文件 + `rename`；`stateDir` 由宿主 `event-access.ts` 固定传入 `join(app.getPath('userData'), 'cycle-queues')`，渲染端无任意路径控制权。
   - 严格单并发 `maxConcurrent = 1`，预算先查后执行，`requiresHeroGate` 未通过必停于 `awaiting_hero_gate`，`simulateFail?: boolean` 支持测试重试上限，`cancel` / `revoke-consent` 写永久墓碑并保证后续零新增 `sideEffectLog`。
   - `recover` 将任何遗留 `running` 项安全转为 `interrupted_recoverable`，绝不静默重放；保留 `dedupKeys` 与墓碑状态。
2. **IPC 与桥接**（最小改动 `event-service.ts`、`event-access.ts`、`preload-app.ts`）：
   - `eventService` options 新增可选 `cycleStateDir?: string`。
   - `event-access.ts` 传递 `cycleStateDir: join(app.getPath('userData'), 'cycle-queues')` 并路由 `op: 'cycle-queue'`。
   - `preload-app.ts` 暴露 `alcaEvent.cycleQueue(scope, payload, requestId?)`。
3. **`packages/client/ui-layout/src/client/delegated-cycle.ts`**（纯函数，无 DOM）：
   - 委托计划创建与预算校验：`createDelegationPlan`、`updateDelegationPlan`、`validateBudget`。
   - 按账号记忆隔离控制：`addMemoryRule`、`correctMemoryRule`、`toggleMemoryRule`、`deleteMemoryRule`、`resolveAccountMemory`（含敏感文本拦截）。
   - 授权反馈导入与撤回：`registerEditionRef`、`importAuthorizedFeedback`（强制 `consent === true`、`<= 64 KB`、版本绑定）、`revokeFeedbackBatch`、`buildFeedbackReview`（严格分离 `observations[]`、`comprehension` 未知判定、`inferences[]` 与 `isolatedSampleOnly` 声明）。
4. **`packages/client/ui-layout/src/client/DelegatedCycleDesk.tsx` + `DelegatedCycleDesk.module.css` + `event-bridge.ts` + `EventDesk.tsx`**：
   - `EventDesk` 顶栏新增第五模式 `持续委托`（默认仍为 `粗剪与三端`）。
   - 无第二层 sticky 顶栏，表格 `overflow-wrap: break-word`，四区块：计划与预算停点、按账号记忆控制、授权反馈导入与观察/推断复盘、持久化委托队列（去重/执行/失败重试/恢复/取消零副作用）。
   - 元数据持久化至 `localStorage`（`alca.cycle.1.<scope>`），队列权威状态落在 `cycle-queue-engine.ts`（单测无桥接时降级内存）。

## 风险与验证分层
- 后端集成：`apps/desktop/tests/cycle-queue-engine.test.mjs`（原子落盘、重复 `dedupKey` 去重、3D 门禁暂停与解锁、预算耗尽停机、`simulateFail` 重试上限、崩溃 `running` → `interrupted_recoverable`、`cancel`/`revoke-consent` 永久墓碑零副作用、`eventService` 接线与非法参数拒绝）。
- L1 纯函数：`packages/client/ui-layout/tests/delegated-cycle.client.spec.ts`（计划校验、严格跨账号记忆隔离、敏感文本拒绝、反馈授权门禁、仅播放量 `unknown` 理解度、观察/推断分离、整批撤回）。
- L2 组件与回归：`packages/client/ui-layout/tests/delegated-cycle-desk.client.spec.tsx` + 全量 `ui-layout/tests`（2× `--maxWorkers=4` + `--maxWorkers=1`）。
- L3 独立实机验收：隔离打包 `Alca.app` 全流程 + 重启恢复持久化 + 360/920 截图复核。
