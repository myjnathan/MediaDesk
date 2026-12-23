---
status: production-module-integration-tested
date: 2026-12-23
---

# MediaDesk 主进程 DSH 普通聊天服务与零原生工具策略

## 安全组合实测

`apps/desktop/resources/dsh/mediadesk-policy.patch.yml` 是 MediaDesk 自有官方配置覆盖层，不修改官方源码。禁用原生编码代理工具提供者：文件读写/搜索、持久 shell、后台作业、技能、目标、子代理/团队、workflow、待办、联网、定时、工具审批/展示、文档/Office、Cordis 自检/插件管理，以及与本轮无关的辅助模型/遥测。

先用隔离官方 SDK 请求观察到默认模型声明 **31 个工具**：`apply_patch, ask_user_question, bash, cordis_inspect, create_goal, edit, get_goal, glob, grep, job_*, list_agents, plugin_manager, present, read, read_image, schedule_*, send_message, skill, subagent*, todo_write, update_goal, wait_agent, web_fetch, workflow, write`。启用覆盖层后，真实请求的工具声明为 **[]（0 个）**。未来仅由 MediaDesk 自有审核过的 Cordis 插件增加业务模型工具；渲染器/模型不能修改该覆盖层。

## 主进程窄服务

`apps/desktop/src/main/dsh-chat-service.ts`（212 行，纯 Node）是主机对官方监督器的聊天门面：

- 一个服务持有一个 `session-…` 普通聊天，不提供任意 RPC、shell、文件或工具转发给渲染器。
- `send(text)` 只接受去空白后 1–16000 字符；发送前同步置 running，防止同一实例并行发送。
- 通过官方 `session/prompt` 驱动，仅从 `session.event` 的 committed `assistant/message` 提取可见 text 块，从 `session.status` 接收整体 running/idle；不自行生成回复或工具循环。
- 官方失败、运行时退出或人工关闭使等待中的 `whenIdle()` 正确失败或结束；服务关闭幂等交给官方 `shutdown`。
- 服务提供快照给未来 Electron `webContents.send` 和 preload 白名单；**尚未接 IPC/渲染器**，不是可用产品入口。

## 红绿/真实集成

新增 `tests/dsh-chat-service-official.test.ts`，先因服务模块缺失红灯；具官方隔离路径时绿灯：

1. 初始快照 phase=`stopped`。
2. `send("你好…SERVICE_R22")` 后 phase=`running`，真实官方 SDK 通过回环确定性 OpenAI-compatible 流返回 `ORDINARY-REPLY-中文`。
3. `whenIdle()` 归零后 phase=`ready`，messages 严格是用户原句和真实助手回复两条，error=null。
4. 模型请求共一次，tools 数量断言为 **0**。
5. 空白输入被主进程拒绝为 `DSH_CHAT_INVALID_INPUT`。
6. `shutdown()` 得 `{code:0,signal:null,graceful:true}`，快照 phase=`exited`。
7. 同次运行的原监督器官方测试仍通过握手、事件、落盘和重新启动 resume。

测试文件默认在无隔离官方路径时显式跳过；本轮设置 `MEDIADESK_DSH_OFFICIAL_NODE`/`MEDIADESK_DSH_OFFICIAL_ENTRY` 实际启用，两项均通过。真实模型质量、真实 Electron 用户路径与打包未验。

## 边界与下一步

- 覆盖层与官方包仍在仓库资源/`/tmp` 的分离状态，未复制进正式安装包，也未接统一打包清单/许可证随包。
- `DshChatService` 还没有 Electron `ipcMain.handle`、preload 事件订阅或左侧栏状态接线；旧左栏仍保留原业务入口。
- 普通聊天不含工具，满足“不误触原生能力”但还不是“正常聊天并能按需调用 MediaDesk 工具”。下一步需接 IPC/渲染器与业务插件白名单、宿主真实只读服务。
- 未实现逐轮取消 UI（SDK stdio 未暴露 cancel）、附件/资料引用、多会话列表或真实供应商验证；不得将本次普通回环通过写成最终产品验收。
