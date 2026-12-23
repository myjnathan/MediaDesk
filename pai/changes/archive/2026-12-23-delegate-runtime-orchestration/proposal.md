# Change: 后台委托由 HarnessRuntime 真正调度

## Why

H1 核心 `HarnessRuntime` 从未被生产 `apps/` 使用；H2/H3 只是业务循环旁路追加事件，不能算 Harness 执行引擎接入。H4 Loop 第一切片让真实后台委托 queued 步骤由 `runtime.run` 调度，同时保留已验收的检查点、恢复、投影与提醒语义。

## What Changes

- `HarnessRuntimeOptions.workerEntry` 改为可选，但未提供自定义 `runner` 时构造即抛 `HARNESS_WORKER_REQUIRED`；显式 host runner 可直接运行。
- `DelegateHarnessJournal.createRuntime(runner)` 为真实服务创建 `HarnessRuntime`；`runBackgroundDelegate` 不再手工 `journal.start/complete/fail` 驱动 queued 步骤，而由 `runtime.run(sessionId,{signal})` 单飞派发。
- 自定义 host runner 将 `action` 映射为 `DelegateStep`，内部承接既有真实 `host.runner` 与计费检查点 begin/resolve/unknown/cancel、身份变化、暂停/撤权/quit 分类；抛 `HarnessWorkerError` 交给运行时追加失败/未知并阻塞。
- 预处理仍对旧 done 检查点迁移与已完成投影对账；运行时完成 snapshot 的 draft result 回填 `applyResult`，`host.complete` 触发提醒。阻塞 snapshot 更新 delegate lastError；open/运行时致命存储异常走既有停止路径。

## Capabilities

### New Capabilities
- `delegate-runtime-orchestration`: 后台委托真实运行时的 queued 步骤调度、适配器检查点与可观察结果兼容。

### Modified Capabilities

## Impact

改核心运行时选项契约、后台 journal/runtime、回归与架构文档；不改真实 `createBackgroundDelegateRunner` 模型/检索代码、提醒 outbox、故事生成或 UI。当前仍为受控主进程 host runner，生产 worker/主机能力桥、openForRun 控面迁移和真实外部验收留后续切片。
