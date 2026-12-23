---
status: production-module-integration-tested
date: 2026-12-23
---

# 官方 SDK 子运行时生产监督器

## 已落地代码

`packages/core/src/agent-host/dsh-runtime-supervisor.ts`（纯 Node、Electron-free）负责启动一个固定官方 DSH SDK stdio 进程、转发 JSON-RPC、收集真实退出结果，不实现模型或工具循环。

- 子进程以参数数组启动，`shell:false`；生产者环境按敏感键/供应商前缀剔除，显式注入仅作为宿主提供的子环境；HOME、DSH_HOME、XDG 全指向本次隔离目录，禁用遥测；不写正式 MediaDesk 数据。
- 协议按官方 newline JSON-RPC 分帧：`request` 支持超时、错误响应、进程异常退出时拒绝全部待办；通知传入宿主回调；无宿主处理器的审批默认 `rejected`、提问默认 `cancelled`，不静默放行。
- `shutdown()` 发送官方 `shutdown` 并等待进程退出，超时才用 SIGTERM/SIGKILL；只有**收到确认且退出码 0**才报 `graceful:true`，异常死亡或非零退出不伪装成功。
- 当前仅完成可执行模块与测试，尚未在 Electron 主进程实例化，也无 UI 入口；真实模型仍是回环确定性桩。

## 红绿与真实官方集成

1. 先写 `tests/dsh-runtime-supervisor.test.ts`，因生产模块缺失红灯；实现后 7/7 通过。覆盖环境脱敏/目录隔离、JSON-RPC 请求通知、单请求超时不误杀运行时、异常退出 9 拒绝待办、卡死关闭升级且不报优雅、确认关闭却退出 7 不报优雅、无宿主处理器时审批拒绝。
2. `tests/dsh-runtime-official.test.ts` 默认显式跳过；本轮设置 `MEDIADESK_DSH_OFFICIAL_NODE` 与 `MEDIADESK_DSH_OFFICIAL_ENTRY` 指向隔离 Node24.22.3 与官方 `@deepseek-ai/dsh@0.3.0-rc.4` 后实际通过：监督器 `start()` 握手得到 `deepseek-harness-sdk-runtime`；本地模型 HTTP 收到夹具模型/流式/临时凭据后请求返回；`session/prompt` 收到 `messageId`，`session/wait` 归零，通知出现 `session.event`、`session.status` 及真实回复标记；`shutdown()` 得到 `{code:0,signal:null,graceful:true}`、`state=exited`、stderr 空；隔离目录找到非空 `session.v4.jsonl.zstd`；第二监督器用同一隔离 home 启动并 `session/resume` 成功后再次优雅关闭。
3. 真实官方集成测试不进入默认外部依赖运行；默认全量应把它记录为显式跳过，不混写成已连真实模型。

## 边界

- 未打包 Node24.22.3 与官方运行库到应用资源，未解析安装路径/升级清单/许可声明；仍不能把 `/tmp` 路径当作产品运行依赖。
- 未接 Electron IPC/渲染器，无普通聊天左栏、宿主真实工具服务或逐轮取消 UI；官方 SDK stdio 不提供逐轮 cancel，后续需选定官方受支持宿主控制通道。
- 契约、审批与原始回复仍须由后续主进程服务持有；监督器只保证子进程生命周期和协议边界。
