# delegate-runtime-orchestration Specification

## Purpose

Make production background delegate queued work actually execute through the reusable HarnessRuntime scheduler while preserving existing billing checkpoints, truthful failures and recovery projections.

## ADDED Requirements

### Requirement: 真实后台服务实际调用 HarnessRuntime 调度

`BackgroundDelegateService` 执行 queued `research`/`draft` 时 SHALL 经真实 `HarnessRuntime.run`，以 `delegateHarnessSessionId` 对应会话单飞派发；核心 `HarnessRuntime` MUST 在无自定义 runner 且缺 workerEntry 时抛 `HARNESS_WORKER_REQUIRED`，显式 host runner MUST 可无 workerEntry 运行。

#### Scenario: 完整生产调度路径

- **WHEN** 真实 BackgroundDelegateService 使用实际 HarnessRuntime 与 host runner 创建并等待完成
- **THEN** 运行时 run 被调用一次且 id 等于派生会话 id，runner 顺序 research→draft、draft 收到研究上下文，委托 completed 且候选正确

### Requirement: 调度迁移保持计费与恢复语义

runner 适配器 MUST 在每个真实步骤前开始计费检查点，成功 resolve payload，异常按 unknown 落账并按核心 unknown/failed 分类阻塞；暂停/撤权/退出和账户/陈旧结果不得伪报 completed 或重放未知结果；旧 done 检查点迁移、draft 投影回填、提醒 outbox 和损坏日志停止保持。

#### Scenario: 既有后台恢复回归

- **WHEN** 运行后台 Harness、恢复边界、提醒 outbox、生命周期与核心运行时测试
- **THEN** 未知不自动重试、显式恢复重排、暂停已知取消、退出提交期间未知、确认写盘/通知失败补偿与投影回填全部保持通过

### Requirement: 明确当前接入范围

本切片 SHALL 只声明后台 queued 步骤真实经 HarnessRuntime；故事生成、openForRun 的遗留状态规范化/显式重排、生产 worker 与主机能力桥 MUST 继续标为未完成，不能据此宣称完整 Harness 产品接入。

#### Scenario: 架构边界

- **WHEN** 检查生产引用与文档
- **THEN** apps 后台路径可见真实 HarnessRuntime 使用，故事路径仍只是旁路日志，实际模型/检索仍在主进程 adapter，文档明确剩余切片
