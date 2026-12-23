# Change: 真实 Worker 的受控宿主能力桥

## Why

真实 worker 此前只支持一个 stdin/stdout 动作，无法承载需要宿主凭证的真实检索或模型调用。直接向 worker 注入密钥/环境不可接受。H4-R4 在真实权限子进程与父进程间增加 allowlist IPC 能力桥，为下一片生产能力 runner 接线提供可验证基元。

## What Changes

- `RunHarnessWorkerOptions.capabilities` 与 `HarnessRuntimeOptions.capabilities` 可选透传；存在显式注册时才附加 IPC，worker 环境只增加 bridge 标志，不继承父进程密钥。
- worker 能力请求经带 version/id/requestId/capability/input 的 IPC 消息发往父进程；父进程校验类型、重复 request ID、allowlist、JSON 输入字节上限，只在父进程调用处理函数并校验输出字节上限。
- 宿主处理器收到独立生命周期 AbortSignal；worker abort、超时或异常结束时取消在途处理器并终止子进程。宿主 `HarnessWorkerError` 保留 code/unknown，其他失败按 unknown 返回；未注册/过大输入为 known。
- 新增真实子进程 fixture 与 4 项测试覆盖密钥不泄漏、allowlist、unknown、取消传播、输入上限和 runtime default worker 两次连续宿主调用。

## Capabilities

### New Capabilities
- `harness-host-capability-bridge`: 真实权限 worker 与父进程之间的 allowlist 能力调用、预算、错误和取消传播。

### Modified Capabilities

## Impact

改核心 worker/runtime types 与真实进程测试。生产能力 worker、故事/后台实际改走 agent worker 与桌面状态尚未接入；桥不宣称限制 worker 自有网络或完整 OS 沙箱。
