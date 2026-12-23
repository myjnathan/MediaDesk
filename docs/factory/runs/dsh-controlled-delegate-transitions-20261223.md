---
status: pause-and-revoke-dev-packaged-pass-resume-unit
date: 2026-12-23
---

# 受控委托状态转换：暂停、恢复申请、撤销

## 通用但仍封闭的写入边界

`DshActionCoordinator` 从单一 pause 泛化为三个明确的 `DshDelegateActionKind`，共享同一受控流程：模型工具只建待确认申请→用户左栏点击对应按钮→主机为精确动作签发并立即消费一次性授权→调用既有委托服务。

| 动作 | 工具 | 服务前置状态 | 实际调用 | 用户影响说明 |
|---|---|---|---|---|
| `delegate.pause` | `delegate_pause_request(id)` | active | `BackgroundDelegateService.pause` | 停止继续执行，不发布 |
| `delegate.resume` | `delegate_resume_request(id)` | paused / stopped | `BackgroundDelegateService.resume` | 可能继续调用模型并产生用量，不发布 |
| `delegate.revoke` | `delegate_revoke_request(id)` | active / paused / stopped | `BackgroundDelegateService.revoke` | 停止且不可恢复，不删除作品、不发布 |

参数摘要包含动作、认证账号和目标；待确认公开对象只多出 `kind`，仍不含账号、内部目标ID或摘要。已有待确认时不会叠加另一动作。授权仍精确绑定 `action + targetId + digest + accountId`，消费一次后先清确认再执行；状态竞态、异常、重放、过期、账号切换或撤销全部无自动重试。

插件现在注册五项自有工具：两个只读与三个写申请；官方31个原生编码工具继续禁用。左栏按 `kind` 显示“确认暂停/确认恢复/确认撤销”按钮及对应标题摘要，不会把恢复或撤销加成同一按钮，也不由模型文字充当确认。

## 单测

- `dsh-action-coordinator.test.ts` 4项：原3项暂停申请/授权/失效边界继续通过；新增恢复与撤销测试。暂停后申请恢复，返回 `kind=delegate.resume`，摘要明确提示可能继续调用模型并产生用量；用户确认后 mock 状态 paused→active。随后申请撤销，摘要明确不可恢复；确认后 active→revoked。已撤销目标再申请恢复/撤销返回 `not_applicable`，没有签发授权残留。
- 既有 IPC 确认/取消、宿主桥、运行时配置与桥路由测试继续通过；测试夹具每次签发唯一 grant ID，修正后红绿。

## 真实 Electron 开发与打包走查

`scripts/smoke-dsh-chat.mjs` 使用固定随包运行时、隔离真实 Electron 和回环确定性模型。实际流程：

1. 前序两读工具、非空甲乙账号内容及隔离保持通过。
2. 甲新建 active 委托「隔离委托甲-R30」。模型读列表后申请暂停；点击前 active 不变；左栏确认暂停后实际 `paused`，无关旧委托保持 `stopped`。同 actionId 重放冲突，确认不额外调用模型；模型再读见 paused。
3. 用户要求撤销该委托。模型再次先读真实 ID，然后调用 `delegate_revoke_request`；官方 tool 结果 `kind=delegate.revoke`，左栏标题“撤销后台委托”，摘要含“不可恢复”。确认前实际状态仍 paused；确认卡 actionId 与暂停的不同。
4. 点击“确认撤销后台委托”后，真实回执显示已撤销，实际委托 `revoked`，无关旧委托仍 stopped；确认不额外调用模型（确认前后请求数14）；同撤销 actionId 重放返回 `REQUEST_CONFLICT`，状态仍 revoked。
5. 模型再次调用 delegates_list，真实看到 revoked 并生成最终回复。全程共16次回环模型请求，每次工具声明精确为五项自有工具；无renderer错误/官方进程残留。
6. 同一走查先以开发构建+新固定捆绑运行时通过；重建 `release-dsh-bundle-smoke/mac-arm64/MediaDesk.app` 后在无 `/tmp` 运行时env的打包可执行中再次通过。

## 有意未做真实恢复

恢复的协调器、桥路由、插件工具、主进程接线、影响说明和单测已完成，但未在真实 Electron 点击确认恢复。真实 `BackgroundDelegateService.resume` 会启动尚未替换的旧后台 runner，可能继续旧 Harness/模型调用，与本次受控确认证据混在一起。待该后台执行器迁移到官方DSH后，再用真实暂停→恢复→active/后续任务证据验收；当前只声称恢复路径单元级通过，不声称真实运行成功。

## 剩余

未接 task.cancel、显式重排、故事生成/改稿/批准、delegate.create 或平台发布；不验证真实模型选择/确认质量、CUA人工终验、签名公证发布。
