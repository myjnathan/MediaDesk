---
status: isolated-experiment
date: 2026-12-23
acceptance: not-product
---

# 官方 DSH SDK：在途工具与优雅关闭/恢复

## 路径与输入

- 前次 [CLI SIGINT 实验](dsh-cancel-spike-20261223.md)退出130并出现会话 flush 警告。官方 `dsh-sdk-jsonrpc-server` 文档提供独立的 `shutdown` 路径：排空在途 Agent、拒收迟到回复并释放持久化；普通 CLI 的 SIGINT 是强制中断。
- 使用隔离 npm 安装的官方 `dsh --profile sdk --patch <临时覆盖>`（官方 stdio JSON-RPC 服务）。模型仍为回环确定性夹具；临时自研 `fixture_wait_for_cancel` 工具等待30秒并记录 `started`/`aborted`/`finished`；不写业务数据。SDK profile 也禁用临时组合的遥测/标题 LLM并剥离真实供应商变量。

## 实测：在途关闭

1. 官方 stdio 首行以 JSON-RPC `initialize` 握手，返回 `serverInfo.name=deepseek-harness-sdk-runtime`。
2. 发送 `session/prompt`，收到 `messageId` 入队回执（不等于完成）；模型桩只收到一次请求并返回工具调用，sentinel 确认工具已经 `started`。
3. 此时发送 `shutdown`（不先发 OS 信号）。官方返回 `{"result":{}}`；sentinel 追加 `aborted`、无 `finished`；模型桩请求总数仍为 1，没有成功第二轮。
4. 官方进程自行退出 **0**，stderr 为空；隔离会话文件 `session.v4.jsonl.zstd` 存在且非空（15876 字节）。相较 CLI SIGINT，没有 `flush on a closed handle` 警告。

## 实测：新进程恢复

在清理前先用同一隔离 `DSH_HOME` 启动**第二个独立官方 SDK 进程**：重新 `initialize` 成功，发送 `session/resume {sessionId}` 返回 `{"result":{}}`；随后发送 `shutdown` 成功，第二个进程退出 0、stderr 空。证明第一进程关闭后的会话日志可被官方重新读取，而非只有文件存在。

## 结论与边界

- 主进程停服/退出应使用官方 SDK 的 `shutdown` 排空，并可等待进程退出/超时后回收子进程；不再用 SIGINT 当优雅取消。
- 这不是逐用户“停止本次回复”：SDK JSON-RPC 方法表当前提供 initialize、prompt/query、resume/wait、working-directory、shutdown 及审批/提问通道，没有单次运行 cancel 方法；`shutdown` 会释放运行时全部会话，不能冒充逐任务取消。逐轮停止需核对官方其他受支持控制面/程序化 Agent `cancel + whenIdle`，保留宿主未知计费保护。
- 仅隔离 SDK 进程与确定性模型；未接 MediaDesk 主进程、真实 Electron、正式打包、真实扣费或 UI。A5 的整套运行时可优雅停服已获工程前片，逐用户停止与业务补偿仍未验。
