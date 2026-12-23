# story-runtime-orchestration Specification

## Purpose

Place real story generation under HarnessRuntime scheduling without changing paid-call checkpoint safety, confirmation retry, cancellation, revocation or source-library save semantics.

## ADDED Requirements

### Requirement: 生产故事入口实际经 HarnessRuntime 运行

`storyTools` SHALL 经 `story-runtime.runBilingualStory` 调真实 `HarnessRuntime.recover/createSession/requeueStep/run`；`executeBilingualStory` MUST 只执行真实检索、模型、校验与计费边界，不得手工 append Harness 事件。

#### Scenario: 成功生成

- **WHEN** production storyTools 以真实 fixture 模型完成一次生成
- **THEN** spy 观测同派生会话 recover→createSession→run，Harness completed summary 为 `{pages:4,posts:1}`，包装器仅在 completed 后清 checkpoint并返回作品

### Requirement: 失败分类与确认恢复保持

已知布局失败、未知供应商失败、用户停止、草稿丢弃、撤权与 runtime 完成写盘失败 MUST 保留既有计费/阻塞/确认重试语义；未知结果自动重试不得启动付费调用，显式确认只重排目标 blocked 步骤。

#### Scenario: 未知失败跨重开确认

- **WHEN** 首次模型连接未知失败，存储重开后自动重试，再以 confirmRetry 显式重试
- **THEN** 自动重试零模型调用并返回确认要求；显式确认同 runId 重排并成功，历史留成 step.unknown→step.requeued→step.completed

### Requirement: 取消、撤权、轮转和清理兼容

取消/丢弃 MUST 落已知取消或失败而非 unknown；成功会话 MUST 在下一生成轮转新 session；completed Harness 未清 checkpoint 时 MUST 确定性轮转而不重跑；撤权与保存点校验保持。

#### Scenario: 完成持久化失败与历史上限

- **WHEN** 注入 Harness step.completed 写盘失败，或历史64个会话均完成
- **THEN** 付费 checkpoint 保留 unknown/阻断自动重放，历史耗尽报 HARNESS_SESSION_HISTORY_LIMIT 而非确认重试死路

### Requirement: 未完成边界如实标注

文档与交付说明 MUST 如实标注：本切片生产执行仍为主进程 host runner，真实模型质量/账号为外部未验；旧 beginStoryHarness SHALL 仅作低层测试夹具且保持生产无引用，生产 worker、能力桥与桌面可观察状态仍留后续。

#### Scenario: 代码引用对账

- **WHEN** 检索 apps 中 beginStoryHarness 与包装入口
- **THEN** 前者只有定义，后者仅 storyTools 调用并接入 HarnessRuntime
