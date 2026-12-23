# 生产后台委托经官方 DSH 真实完成

## 实测边界

在同一真实隔离 Electron 第二进程（已配置 active LLM）通过真实 IPC 创建甲账号后台委托，生产 `BackgroundDelegateService` 构造的 runner 带固定随包官方 DSH 配置。模型桩是回环确定性 OpenAI-compatible 服务，不是真实供应商。

- `隔离委托甲-R30`：走真实 research→draft 到官方 DSH，桩故意保持该草稿会话不返回，委托仍 active。随后模型申请暂停，用户确认一次性授权，官方会话中止并真实变 paused；再经模型申请撤销、用户确认真实变 revoked。
- 同账号另建 `隔离委托甲-R34`：桩只对该草稿提示返回官方 assistant 文本 `DSH-ELECTRON-DRAFT-R34`。真实生产服务受理 active 后经 research→draft 官方会话完成，最终委托记录实际为 `completed`，`candidateSummary` 包含官方返回文本。测试轮询真实 `schedule:local delegate-list`，不直接修改存储。
- `backgroundDshRequests()` 实际为 2：一条保持挂起用于控制状态，一条官方完成用于业务吸收。桩把后台提示与交互回合分开计数；27 次交互官方回合的断言保持通过。
- 无 renderer error，退出后无官方进程残留。开发构建及重建后的未签名 `release-dsh-bundle-smoke/mac-arm64/MediaDesk.app` 均通过。

## 意义与限制

这比 R34 独立生成函数又前进一步：生产主进程的后台委托现在真实经过调度、provider 配置、官方隔离会话、assistant 结果投影、外层 worker/checkpoint 并回到业务 completed。研究步骤仍由旧 creatorResearch/旧 worker capability 外壳承载；新草稿由官方 DSH 执行，但尚未替换旧外层。真实模型文本质量、费用审批、恢复后续跑、逐轮取消、远程平台、签名分发和 CUA 终验仍未完成。
