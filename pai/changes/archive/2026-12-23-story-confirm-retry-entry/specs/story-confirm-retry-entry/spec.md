# story-confirm-retry-entry Specification

## Purpose

Provide a truthful, explicit recovery path in the real renderer for story generations whose billing result is unknown, preserving paid-call idempotency and preventing accidental resubmission.

## ADDED Requirements

### Requirement: 未知计费结果通过结构化确认码进入待确认状态

故事工具在未知/pending 检查点阻断、非中止异常把检查点落为 unknown、Harness 会话阻塞/崩溃窗口或 Harness 完成事件持久化失败落 unknown 时 SHALL 返回 `CONFIRM_RETRY_REQUIRED`；已知失败（含历史 completed 轮换达到 64 个上限）SHALL 保持 `EDIT_FAILED`。渲染器 SHALL 仅在收到确认码时保留 `{goal,message,localText?}`（`localText` 为失败时附件快照）并将确认勾选重置为未勾选；已知失败、新对话或身份切换 SHALL 清除待确认状态。

#### Scenario: 未知阻断与已知失败分流

- **WHEN** 后端返回 `CONFIRM_RETRY_REQUIRED`，或返回普通 `EDIT_FAILED`
- **THEN** 前者显示待确认目标且默认未勾选，后者不显示确认重试分组；新对话/身份切换后待确认与勾选均清空

### Requirement: 只有显式勾选并点击才带确认重发同一目标

界面 SHALL 在待确认错误匹配且非忙碌时显示 `role=group`「确认重试生成」、未勾选的用量核对复选框与禁用的「确认重试」按钮。未勾选或未点击时 MUST 不发起新故事调用；勾选并点击后 SHALL 只发起一次同一目标与所附资料的故事请求，payload 包含 `confirmRetry:true` 及原附件快照而非当前改动后的附件，不重复追加用户消息气泡；成功后清除待确认/勾选并保存新作品，普通首次生成 payload MUST 省略 `confirmRetry`。

#### Scenario: 真实 Electron 阻断后显式恢复

- **WHEN** 模型请求在途遭遇 SIGKILL，重启后普通提交同一目标被未知检查点阻断
- **THEN** 模型请求数不变且界面显示未勾选禁用态；勾选后按钮可用但请求数仍不变；点击后新请求发生、新作品保存、原作品修订不变、确认控件消失且用户气泡仍只有一个

#### Scenario: 完成事件写失败与原附件不变

- **WHEN** Harness `step.completed` 写失败，或检查点已 done 但 Harness 运行步骤在崩溃窗口重开；或失败后用户把引用资料 A 换成 B 再确认
- **THEN** 前两种场景返回确认码且自动重试零新增模型调用，显式确认后继续；附件切换后确认重试仍发送原目标与原资料 A

### Requirement: 视觉与验收边界

确认分组 SHALL 在 1280×840 创作页清晰可读，不新增嵌套卡片或占位假入口；截图 SHALL 覆盖禁用、勾选与恢复成功态。该证据仅证明本地回环模型样本的界面恢复，不代表真实模型连通、真实平台账号回执或公开发布。

#### Scenario: 检查确认控件截图

- **WHEN** 隔离 Electron 运行到阻断/勾选/成功阶段
- **THEN** 保存独立截图并检查文案、复选框与按钮可见且无溢出/重叠；明确不将其当作真实模型验收
