# Change: 提前落地 Agent Harness 的持久会话、沙箱策略与运行时 worker 基础

## Why

MediaDesk 首版的自有轻量 Harness 是后续自主执行、恢复、工具隔离和成品验收的共同底座。现有故事生成与后台委托各自持有临时步骤状态，缺少可复用的追加式会话日志、逐调用沙箱策略和受控子进程 worker。继续向上堆叠用户能力会让恢复和权限语义分散。

本轮借鉴 DeepSeek Harness 的 session 事件日志、checkpoint policy、sandbox policy 与 exec-host worker 边界，以及 PAI 的显式失败/未知语义，先落地不依赖 Electron 的 core 基础件，并用真实子进程和持久化测试验收。

## What Changes

- 新增 `packages/core/src/harness/`：版本化会话事件日志、状态折叠、追加前校验与持久化加载；恢复时把中断的 `running` 步骤收敛为 `unknown` 并阻塞自动重放，只有显式确认后才能重新排队。
- 新增逐调用沙箱策略：默认 `read-only`，显式 `workspace-write`；工作区与附加可写目录必须为绝对物理目录，执行前复查根路径未被替换为软链接。
- 新增 Harness worker 客户端：直接以 Node 权限模型启动受信 worker，不拼 shell；只继承最小环境，不继承 API key 等变量；工作区写入按策略授予；主机强制超时、取消、输出上限并终止整个进程组；校验请求/响应 id 与协议。
- 新增 `HarnessRuntime`：派发前持久化步骤意图，完成后记录结果；worker 未知退出不自动重放；支持步骤间暂停、恢复、取消与显式重试未知步骤。
- 本轮不把通用 Harness 强制接入现有 `runBilingualStory` 或后台委托 UI；先提供独立、可验收的核心边界，后续变更再接入真实 agent 路径。网络隔离、操作系统级沙箱和真实模型验收仍为未验项。

## Capabilities

### New Capabilities
- `agent-harness`: 为 MediaDesk 的本地自主任务提供可恢复的会话日志、逐调用沙箱和受控 worker 执行边界。

### Modified Capabilities

## Impact

新增 `packages/core/src/harness` 与对应测试/夹具，不改现有 IPC、渲染器、模型调用、数据库结构和用户应用安装。核心包保持零 Electron 依赖。
