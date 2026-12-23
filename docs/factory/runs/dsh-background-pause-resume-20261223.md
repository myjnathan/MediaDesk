# 生产后台真实暂停、恢复并完成第二官方草稿

## 修复

真实 R35 恢复测试暴露：`BackgroundDelegateService.pause` 只更改外部记录和 journal，没有中止活动 controller；生产本已为 `paused/running`，恢复时旧 run entry 仍存在，新运行被当作已有进行中任务等待。修复为启用官方后台执行的 runner 显式标记 `abortOnPause`；服务仅对此类 runner 在状态转 paused 后立即 `#abort(id,"pause")`，随后写 journal。暂停/迟到 stop 的暂停意图已在前轮修复。全量初跑发现这违背旧 runner 测试要求的“等待已付费步骤自然结算、恢复不重放”，因此保留未标记旧 runner 的延迟结算语义。32项相关测试共同通过。

新增 `delegate-runtime-orchestration.test.ts` 第3项：runner draft 等待 abort，pause 返回 paused、abort 信号触发、draft 调用数仍1；显式 resume 返回 active，等待旧 run 结束后新建草稿尝试，最终 completed 且摘要来自第二次调用。

## 真实 Electron

同一隔离 Electron 第二进程使用已捆绑固定官方 DSH、非空输出与回环模型：

1. R35 新建 active，首次到达官方后台草稿提示；模型桩保持不回复。
2. 交互模型读真实 R35、调用 delegate_pause_request；左栏确认后真实 paused，后台 controller 被 abort，首个官方会话关闭。
3. 用户请求恢复，模型读真实 paused R35、调用 delegate_resume_request；左栏确认卡明确提示可能继续调用模型并产生用量。
4. 点击确认前仍 paused；点击后真实 active 并重新进入草稿，桩对第二 attempt 返回 `DSH-RESUMED-R35`。
5. 生产 delegate-list 实际变 completed，候选摘要包含 DSH-RESUMED-R35；后台官方请求由3增到4，交互请求数保持33，确认不另调交互模型；重放 resume 授权返回 REQUEST_CONFLICT。
6. 模型再读 R35 得 completed。R30 仍用于保持→暂停→撤销；R34 仍完成；九工具、排期取消和卡片重排回归保留。最终35次交互官方回合、4次官方后台草稿请求、0旧后台请求，无残留进程。

开发构建与重建未签名打包应用均通过。仍是确定性回环模型；research 与旧 worker 可见外壳未迁，完整持续多轮恢复/未知费用保护/逐轮取消/真实供应商/CUA/签名分发未验。
