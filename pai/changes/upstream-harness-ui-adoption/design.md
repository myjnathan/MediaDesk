# Design — 已确认：LobsterAI 式引擎替换

> **2026-12-24 边界更新**：负责人最新授权前端尽量整页移植官方 DSH／参考工作台，第三方功能以弹窗呈现。上述“不把 DSH 官方 UI 整包用于产品界面”的旧限制已被 `v03-official-workbench-parity` 取代；本变更已交付的固定运行时、业务内核与旧自研退役继续有效。见 [后继设计](../v03-official-workbench-parity/design.md)。

## 决策

采用网易有道 LobsterAI 3.0 的公开路线：保留 MediaDesk 自己的 Electron、React 产品界面、账号隔离、作品/图文数据和业务；用随包捆绑的完整 DSH 引擎替换自研 Agent 内核。不是将 MediaDesk 改造成 DSH 的薄插件，也不是让用户单独运行 DSH，也不是继续摘取几个 UI 函数。

## 边界

- **保留的 MediaDesk 产品层**：Electron 壳、图文/作品/任务界面、业务数据库、LLM 配置 UI、内容创作领域、creator library 授权及最终保存策略。
- **直接采用的官方 DSH**：agent-loop、会话/上下文/压缩、系统提示、模型适配、工具注册与调用循环、审批/排队/取消、工具轨迹与设置。固定上游版本并保留 MIT。
- **MediaDesk 自研的 DSH 接入**：一个自研 Cordis bundle/插件，在同进程/官方宿主契约内向 Agent 注册业务工具；宿主执行账号隔离、已授权资料边界、创建/撤权原句确认和付费副作用限制。按 LobsterAI 的方式通过配置/补丁关闭与产品重复的官方组件，但先证明不破坏核心循环。
- **删除的旧实现**：`packages/core/src/harness/`、`assistant-agent.ts`、`assistant-chat.ts`、旧自研原生工具协议兼容、`story-harness.ts`、`story-runtime.ts` 的 Harness 包装、`background-delegate-runtime/session/worker`、`harness-production-worker.mjs`、`assistant-delegate-control.ts`、自研循环的旧测试与烟雾，以及先前零散抄写的 DSH React/CSS 模块。产品业务 `story-bilingual`、`story-checkpoint` 的付费保护、委托记录、作品存储不属于自动丢弃项，需先迁移到新工具边界或保留为纯业务模块。

## 参考实现与资产

- 固定 DSH 源码参考：`~/Documents/Codemylife/reference/deepseek-harness`，commit `9e7a0955611d0ce6ad198b8b750cbb90ee1d120b`，已下载完整相关包；仅作来源，不发行整个 monorepo。
- 参考产品：[netease-youdao/LobsterAI](https://github.com/netease-youdao/LobsterAI) 的公开说明：`vendor/dsh-runtime/` 固定运行时、`dsh-bundles/` 自有 bundle、版本化补丁、Electron 自有 UI、内置 pnpm/CLI 和兼容 `lobster_agent_rules`。不复制其品牌或业务资产。

## 迁移顺序（保持产品可用）

1. 记录并冻结决策；完整备份旧工作树到仓库外；建立删除清单。
2. 先清理旧自研协议循环/局部 DSH 拷贝，配置基线静态检查，确保业务工作区与构建仍成立。
3. 在新 `vendor/dsh-runtime`/bundle 中固定并构建官方运行时，隔离数据目录、回环地址、确定性模型验证启动/退出。
4. 将旧业务工具逐个注册给 DSH，宿主侧原语留在 MediaDesk，真实工具结果端到端。
5. 将左栏换为官方会话运行结果，通过后彻底删除旧调度/故事包装/委托桥及专属测试，不保留双轨。

## 验收和回滚

不提交、不推送、不接触真实平台账号。真实 Electron/Computer Use 验证普通自由聊天、上下文跟进、自然工具选择、结果和取消。真实供应商付费证据另列。若迁移失败，仓库外备份可恢复旧产品；不会通过恢复自研 Harness 作为静默回退。
