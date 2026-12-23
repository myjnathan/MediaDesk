# 后台委托草稿改走官方 DSH：第一阶段迁移

`dsh-story-runner.ts` 的 `generateWithDsh` 为每次后台 draft 创建独立 runtimeKey 和官方 DSH 服务，构造含授权资料的候选制作提示；只取官方 assistant 最终文本作为候选摘要，中止信号关闭会话，不伪造回复。生产 runner 有效配置时 draft 分支改用该函数，secret 不在 patch 中。

官方固定捆绑 Node/入口集成测试通过1/1：真实会话收到 `[MediaDesk DSH draft]` 和授权摘要，声明9项自有工具，返回“DSH后台候选摘要-中文”。全量静态通过。

这是第一阶段：外层 BackgroundDelegateService/checkpoint、旧 worker 壳、research 和未配置时旧直接模型回退仍在。Electron 九工具交互回归通过，但后台草稿请求计数0，不能作为 Electron 完整后台完成证据。完整后台 research→draft→completed、恢复真实启动、真实供应商、签名分发和CUA仍缺。
