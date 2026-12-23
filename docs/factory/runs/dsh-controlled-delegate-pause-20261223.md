---
status: isolated-dev-and-packaged-electron-write-confirmation-pass
date: 2026-12-23
---

# 第一条受控业务写入：模型申请暂停委托，用户确认后一次性授权执行

## 能力边界

模型只新增工具 `delegate_pause_request(id)`。它只提交针对当前账号某个准确 active 委托的暂停**申请**；工具并不签发授权、不调用暂停服务。模型没有得到 HostGrantLedger、账号 ID、任意写入参数、恢复/取消/重排或平台发布接口。

主进程 `DshActionCoordinator` 核对当前认证账号、目标属于当前 `delegates.list()`、状态为 `active`，生成随机 actionId 和最近5分钟到期的一笔待确认对象。标题/摘要只供用户核对委托主题、平台、当前状态与影响；发往渲染器的公开确认对象不含 accountId、targetId、digest或授权。已有待确认对象时不会叠加第二条写申请。

## 用户确认才签发并消费

- 左栏自有界面显示确认卡：“暂停后台委托「隔离委托甲-R30」”、平台/状态/影响说明，并明确“模型只提出了申请，点击前没有更改任何内容”。按钮为“取消”“确认暂停”。
- `dsh:chat` 仅在原有受信sender校验下新增 `confirm`/`dismiss`，主进程忽略模型文本中的任何确认声称；模型工具返回 `confirmation_required` 本身不会触发写入。
- 接收确认时协调器重新核对当前账号与未过期。随后 `HostGrantLedger.issue()` 为精确 `accountId + turnId + delegate.pause + targetId + parameterDigest + expiresAt` 签发；同事件循环立即以同一精确字段 `consume()`。只有授权成功才清除待确认并调用既有 `BackgroundDelegateService.pause(id)`。
- 授权消费后至多执行一次动作；若目标状态竞态变化或结果不确定，返回“先读取实际状态”，不自动重试。重放同一 actionId 在协调器处即失效。
- 账号切换与停服继续撤销账本未用授权；同时清除协调器待确认并推送快照。

## 红绿测试

- `tests/dsh-action-coordinator.test.ts` 3项：申请不调用 pause、不签发授权、公开快照无敏感内部字段；确认后只签发并消费一次、只调用一次 pause、重放无效；切换账号/过期/取消均无签发和写入。
- `tests/dsh-chat-ipc.test.ts` 增加1项：确认/取消只能到注入的主机动作协调器，重放映射 `REQUEST_CONFLICT`，缺少协调器为 `DSH_UNAVAILABLE`，不伪造聊天文本。

## 真实 Electron 与打包应用走查

`scripts/smoke-dsh-chat.mjs` 继续使用隔离真实 Electron、产品IPC创建的非空甲乙账号、随包固定官方DSH/Node和确定性回环模型：

1. 前序两只读工具/账号切换验证保持通过。
2. 切回甲后经真实IPC新建 active 委托「隔离委托甲-R30」；上一进程留下已为 `stopped` 的旧委托仅作无关记录。
3. 用户请求暂停；模型先调 `delegates_list` 获取实际 ID，再自主调 `delegate_pause_request`。官方工具结果含 `confirmation_required`，最终回复等待确认。此时生产列表两对象仍为 old `stopped` / target `active`，模型没有写权限。
4. 左栏显示真实确认卡；IPC快照含 actionId/标题/摘要/到期，不含账号ID。点击“确认暂停”前目标仍 active。
5. 点击“确认暂停”后真实回执显示已暂停，确认卡消失，快照 confirmation=null；生产列表目标实际 `paused`，旧委托仍 `stopped`。
6. 同 actionId再次走IPC confirm返回 `REQUEST_CONFLICT`；目标仍 paused。该次UI确认没有额外调用模型（确认前9次请求，确认后仍9次）。
7. 用户再请求读取，模型调用 delegates_list 并看到真实 `"status":"paused"`；最终回复 `PAUSE_STATE=paused`。
8. 模型声明只有三个自有工具，官方31原生工具仍禁用。无renderer page/console error，退出无残留官方进程。

以上先在开发构建用新固定捆绑运行时通过；随后重建独立 `release-dsh-bundle-smoke/mac-arm64/MediaDesk.app`，以无 `/tmp` 运行时env的打包可执行再次完整通过。

## 尚未完成

仅 `delegate.pause` 一条写动作，不含恢复、撤销、创建、取消任务、显式重排、故事生成/改稿/批准或任何平台发布；这些需分别建立授权、语义和验收。无真实模型/真实供应商确认行为、GUI人工CUA终验或签名发布。
