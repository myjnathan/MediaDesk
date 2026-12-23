---
status: isolated-experiment
date: 2026-12-23
acceptance: not-product
---

# 官方 Agent.cancel：逐轮停止、idle、落盘与继续对话

## 受支持接口

固定安装的官方 `dsh-agent` 公开 Agent 接口定义 `cancel(cause, options)` 与 `whenIdle()`；`dsh-api-session-controller` 的 `cancel({sessionId})` 对活跃普通 Agent 调用 `agent.cancel({kind:'user'}, {keepInbox:true})`，只返回 `{accepted:true}` 作为接纳回执。SDK stdio 协议不暴露逐轮 cancel；整套 `shutdown` 与前次 SIGINT 都不能替代它。

## 隔离实验

临时自研工具 `fixture_wait_for_programmatic_cancel` 使用官方 `defineTool`，在工具等待期间由隔离测试定时器调用同一公开 API `exec.agent.cancel({kind:'user'},{keepInbox:true})`，并调用 `exec.agent.whenIdle()` 观察静止。定时器是测试触发方式，不是产品宿主通道；生产必须从模型无法控制的宿主/官方会话控制面发出。

实际顺序：

```text
started（waitMs=30000）
host-cancel-requested（agentStatus=running）
tool-aborted（agentStatusAtAbort=running）
cancel-returned（agentStatus=running）
when-idle-resolved（agentStatus=idle）
```

- 官方 headless `--json` 事件：`session → status → status → tool_call → tool_result → status → status → final`。
- `tool_result`：`status=error`、`Error: tool cancelled by official Agent API`；没有 `finished`。
- `final.reason={"kind":"aborted","reason":{"kind":"user"}}`，最终文本为空。
- 模型桩只收到一次请求，没有第二次成功请求；即使桩对错误情况预设了 `SHOULD-NOT-COMPLETE`，也未被调用。
- stderr 为空；没有 SIGINT 的 closed-handle flush 警告。CLI headless 对非 completed 按设计退出 1；这不等于持久化失败，也不是整套运行时停服路径。
- 取消后的隔离会话文件已落盘：`session.v4.jsonl.zstd` 10327 字节。

## 取消后继续

启动新的官方 headless 进程，以同一隔离 `DSH_HOME`、`--session-id` 恢复该会话，再发送普通消息 `AFTER_CANCEL_R19`。退出 0、终态 `completed`、输出 `AFTER-CANCEL-OK`。第二次模型请求 `roles=[system,user,user,assistant,tool,user]`，原始请求同时包含取消轮的用户标记与第二轮标记。说明取消后日志可重新读取，并继续保留已发生的用户/工具历史。

## 边界

- 证明官方逐轮 Agent API 的在途中止、idle、终态、落盘与继续对话；没有证明生产宿主从另一进程安全发出控制、官方 Web session-controller 的 HTTP/WebSocket 接线、保留队列语义、真实付费/撤权 unknown 或 Electron UI。
- 整体停服仍使用前次 [SDK shutdown 实验](dsh-sdk-graceful-shutdown-20261223.md)；逐轮停止用 Agent.cancel/会话控制 API 或等价官方通道。两者不能相互冒充。
