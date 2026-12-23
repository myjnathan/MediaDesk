# harness-host-capability-bridge Specification

## Purpose

Give a real permission-mode worker a bounded, cancellable, allowlisted host capability channel without exposing credentials or handler implementations to worker environment.

## ADDED Requirements

### Requirement: 只有显式注册的能力可由真实 worker 调用

未注册能力的 worker MUST 保持原 stdio 路径且环境不含 bridge 标志；显式注册后父进程 SHALL 经 IPC 接收版本化请求并仅解析 allowlist 中处理函数。

#### Scenario: 宿主密钥不泄漏

- **WHEN** 真实权限 worker 请求已注册 lookup，宿主处理器读取父进程测试密钥并返回结果
- **THEN** worker 收到宿主返回结果，worker 自身环境没有宿主密钥；请求 model.admin 时处理器调用次数不变且返回 CAPABILITY_UNAVAILABLE

### Requirement: 能力调用遵守字节预算、错误与取消边界

能力输入/输出 MUST 在父进程调用/回传前按既有字节上限校验；宿主 HarnessWorkerError MUST 保留 code 和 unknownOutcome，其他宿主错误按 unknown 处理；worker abort/timeout MUST 终止 worker 并取消宿主处理信号。

#### Scenario: 未知错误、取消与超预算

- **WHEN** 宿主能力抛 unknown 错误，或调用期间 worker 被 abort，或 capability 输入超过上限
- **THEN** 分别返回同 code unknown、WORKER_ABORTED 且宿主 signal 观察到 abort、CAPABILITY_INPUT_LIMIT 且处理器零调用

### Requirement: 默认 runtime worker 经桥取得结果并持久化

`HarnessRuntime` default runner SHALL 透传 capabilities；真实 worker 多步能力调用完成后 MUST 只在真实返回后持久化 completed。

#### Scenario: 连续两步宿主调用

- **WHEN** runtime 步骤 action 顺序调用宿主 first 与 second
- **THEN** 宿主按序执行 20→21 并返回 42，Harness 步骤 completed 结果 answer 为 42

### Requirement: 接入边界如实标注

文档和交付 MUST 说明当前验证是核心桥与真实 fixture，生产能力 worker 接线尚未完成；不得把 allowlist IPC 写成 worker 自有网络受限或完整 OS 沙箱。

#### Scenario: 架构边界

- **WHEN** 核对生产 caller 与架构文档
- **THEN** 后台/故事仍为主进程 host runner，生产 worker/capabilities 注册、桌面状态与最终打包留后续
