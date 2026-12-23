---
status: production-ipc-wired-service-unconfigured
date: 2026-12-23
---

# DSH 聊天窄 IPC 与 preload 事件白名单

## 已接线

- `apps/desktop/src/shared/dsh-chat.ts` 定义跨进程快照/消息类型，不包含运行时路径、任意 RPC 或工具操作。
- `apps/desktop/src/shared/bridge-events.ts` 固定允许的事件名单：`workspace-interrupted`、`dsh-chat:snapshot`；其他名称（包括原型键和非字符串）均拒绝。
- `apps/desktop/src/preload/index.ts` 的 `window.creatorhub.on(channel, listener)` 仅为白名单事件注册 `ipcRenderer.on`，返回值可移除同一监听器；不暴露 `ipcRenderer` 或任意 Electron 事件。
- `apps/desktop/src/shared/ipc-channels.ts` 新增 `dsh:chat` 通道与 `DSH_UNAVAILABLE` 错误码，主进程/渲染器都补齐错误文案。
- `apps/desktop/src/main/handlers-dsh-chat.ts` 只处理 `{op:"status"}` 与 `{op:"send",text}`。拒绝任意 `rpc`、`shutdown` 等操作；无效载荷、空白或超过16000字不调用服务；忙映射 `REQUEST_CONFLICT`，不可用映射 `DSH_UNAVAILABLE`。
- `apps/desktop/src/main/electron-shell.ts` 已把处理器注册到现有受信 sender 校验的 IPC 表中，但**当前明确注入 `null`**。因此 `status` 如实 `{available:false,snapshot:null}`，`send` 返回 `DSH_UNAVAILABLE`，不会交付假聊天。

## 红绿证据

`tests/dsh-chat-ipc.test.ts` 先因模块缺失红灯，最小实现后3/3通过：只允许命名事件；status/send 对真实注入服务工作；缺失运行时、畸形载荷、特权操作、超长/空白文本及忙状态均按契约失败。

## 尚未完成

- 尚未把 `DshChatService` 由主进程按打包运行时/当前模型供应商配置实例化；安全覆盖层和 Node/官方包仍待统一随包。
- 尚未把 `onSnapshot` 接到当前受信 `webContents.send`，渲染器也没有状态存储/发送界面。
- 旧左栏仍走原路径；本切片不提供可用 Agent 聊天，也未接业务工具、逐轮取消 UI 或打包验收。
