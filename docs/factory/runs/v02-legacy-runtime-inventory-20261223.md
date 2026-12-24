# v0.2 旧运行时依赖盘点（Round 17）

基线：`main@072802e` + 本轮尚未提交的 v0.2 增量。此盘点只记录生产可达引用；没有删除或迁移任何旧代码。

## 仍可达的生产链

| 模块 | 当前事实 | 迁移/删除前置 |
|---|---|---|
| `packages/core/src/harness/runtime.ts` | 旧 `HarnessRuntime` 仍实现会话/步骤日志；`background-delegate-session.ts` 的 `createRuntime` 实例化 | 官方 DSH 路径需接管 durable 委托运行、取消、恢复、终态与未知计费保护，先红绿等价证据 |
| `apps/desktop/src/main/background-delegate.ts` | 构造 `DelegateHarnessJournal`，经旧 `runBackgroundDelegate` 执行；即使官方 runner directExecution 也仍走此控制包装 | 显式替换外层协调器并保账号切换、暂停/撤销、提醒 outbox、失败回滚 |
| `apps/desktop/src/main/background-delegate-runtime.ts` | 运行旧 runtime action；调用 `executeDelegateStep` | 等外层状态/恢复迁移后整体删除 |
| `apps/desktop/src/main/background-delegate-worker.ts` | `executeDelegateStep` 在 `runner.directExecution === true` 时直接调官方 runner；无 officialDraft 的旧路径仍可进入 worker 包装 | 先令非官方配置显式不可用或迁移；删除 worker 入口与打包配置前补测试 |
| `apps/desktop/src/main/background-delegate-runner.ts` | research 步仍调用 `creatorResearch`；无 officialDraft 时走旧 OpenAI client 生成摘要 | 保留已确认研究来源语义，迁至官方受控插件/步骤；旧后半回退删除 |
| `apps/desktop/src/main/story-bilingual.ts` | 仍引用 `creatorResearch/creatorTurn/readCreatorSettings` 的旧故事生成函数 | 确认聊天/传故事入口已无调用后再删除旧函数；业务解析/保存纯函数保留 |
| `packages/core/src/harness/*` | runtime、sandbox worker、日志等旧核心及专属测试仍在 | 对应生产调用和构建入口清零、回归通过后删除，不把只剩测试引用当可证明单一生产 |

## 已确认的局部收敛

- 官方 DSH 普通聊天及后台 runner 已实际接入。
- 官方 draft runner 设置 `directExecution` 与 `abortOnPause`，`executeDelegateStep` 在该分支跳过旧沙箱 worker，直接执行官方 runner。
- 后台迁移不会删除业务账号隔离、付费检查点、未知结果阻断、提醒反重、作品保存与批准闸门。

## 下一步（先红绿后删）

1. 写决策表：哪些旧委托状态需迁移，哪些 old unknown/pending 只读/人工处理，避免自动重放费用。
2. 建官方显式委托协调器，替代旧 journal/runtime/worker 的调度职责；用现有后台生命周期/恢复/通知回滚回归作等价对照。
3. 官方配置 unavailable 时明确失败，不进入旧摘要生成回退。
4. 清理旧生成函数及 packages/core harness、worker 入口、构建/策略配置、专属测试和未引用依赖。
5. 静态导入/打包断言生产入口无旧 HarnessRuntime/worker 引用后才标记 Goal②完成。
