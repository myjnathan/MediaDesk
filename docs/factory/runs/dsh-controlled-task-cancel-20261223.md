---
status: isolated-dev-packaged-electron-task-cancel-pass
date: 2026-12-23
---

# 受控取消任务排期：先读真实本账号任务，再申请、确认、一次性授权

## 工具与授权

- 新增只读 `schedule_list(limit)`：经随机bearer宿主桥固定 `/v1/schedule/list`，从现有 `ScheduleStore.list(currentAccountId)` 只投影 `id/draftId/platform/plannedAt/status`，limit整数1–20。插件把 null plannedAt 规范为空字符串以满足输出 schema。
- 新增写申请 `task_cancel_request(id)`：只提出待确认；协调器新增 `task.cancel` kind，核对当前账号、目标属于当前账号、目标状态不是 completed/cancelled。标题“取消任务「主题」”，摘要明确从排期移除、不删除作品、不影响已生成草稿、不发布。
- 左栏按 kind 显示“确认取消任务排期”按钮；公开待确认不含账号、内部目标ID或digest。
- 用户确认后 `HostGrantLedger` 对 `task.cancel + accountId + targetId + digest` 精确签发并立即消费；随后调用现有 `ScheduleStore.remove(id, currentAccountId)`。删除仅作用于当前账号匹配的排期条目，作品/草稿存储不被调用。重放、过期、切换账号与之前委托动作相同。
- 插件现共七项自有工具：works/delegates/schedule 三个读工具；delegate pause/resume/revoke 与 task cancel 四个写申请。官方31原生编码工具仍禁用。

## 验证

- 协调器新增第5项测试：申请 `task.cancel` 不调用删除、不签发授权；确认只删一次并返回 cancelled；同待确认期间其他动作不能替换它；目标删除后再次申请 not_found；completed 不适用；授权账本无残留。
- 真实 Electron 先以开发构建+固定捆绑官方运行时通过，再重建未签名 `release-dsh-bundle-smoke/mac-arm64/MediaDesk.app`、无 `/tmp` 运行时env复跑通过。
- 隔离真实 Electron 以真实产品 IPC 在第一进程甲账号创建排期「隔离排期甲-R32」；第二进程同账户操作：
  1. 模型收到取消请求，先调用 `schedule_list` 得到真实非空排期与ID。
  2. 模型调用 `task_cancel_request`；官方 tool 结果 `kind=task.cancel`，左栏显示“取消任务「隔离排期甲-R32」”、说明不删作品。此时真实排期仍存在。
  3. 点击确认前请求数19；点击后共仍19（确认不额外调用模型）。回执显示已取消排期、实际 schedule 列表不再包含目标条目；真实作品列表仍含关联作品。
  4. 同 actionId重放返回 `REQUEST_CONFLICT`；模型随后调用 `schedule_list` 读取 `"schedule":[]` 并生成最终回复。
- 全流程连同前面委托 pause/revoke 共21次回环模型请求，每次工具声明精确七项；无renderer错误、无官方进程残留。恢复仅协调器/接线级证据，仍未真实点击。

## 边界

- task.cancel 目前只针对本地排期条目，不代表取消平台侧已发布或远端任务；不调用真实平台。
- 未做显式故事重排、改期/重排展示、故事生成/批准、delegate.create、取消平台发布；真实后台 runner/worker 迁移与真实供应商模型仍是后续主线。
