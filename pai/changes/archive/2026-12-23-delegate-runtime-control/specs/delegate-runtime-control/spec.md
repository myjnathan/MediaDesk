# delegate-runtime-control Specification

## Purpose

Make HarnessRuntime the sole production writer for delegate session creation, recovery and requeue while preserving unknown paid-call blocking and done-checkpoint reuse.

## ADDED Requirements

### Requirement: 生产会话创建与恢复由运行时完成

生产后台存储适配器 MUST 通过 `runtime.recover` 打开已有会话，缺失时 `runtime.createSession`，创建竞态重新 recover；MUST NOT 暴露手工 Harness append 驱动 API。损坏日志 MUST 在 runner 前失败并保留原字节。

#### Scenario: 首次调度与恢复路径

- **WHEN** 真实服务首次启动并完成缓存 done/阻塞会话恢复
- **THEN** spy 观测到真实 recover、createSession、requeueStep、run，adapter 调用真实 runner 的顺序与结果保持

### Requirement: 未知结果自动阻断，显式确认才 requeue

unknown/pending 检查点且非显式恢复 MUST 只停止，不调用 `runtime.requeueStep`，Harness blocked 不自动运行；显式 resume MUST 先取消匹配旧操作，再调用 `runtime.requeueStep` 指定 blocked 步骤，并允许 runtime 继续执行。

#### Scenario: draft 未知后重启与人工确认

- **WHEN** 首次 draft 抛错成 unknown，第二服务自动 resumeOnLaunch，之后用户显式 resume
- **THEN** 自动重启停止且 requeue 记录为空；显式恢复只 requeue `draft` 一次并最终 completed

### Requirement: 已证 done 的旧检查点通过运行时安全复用

若 runtime 对应步骤 blocked unknown/failed 而检查点仍为 done，MUST 仅 requeue 该步骤；runtime 派发到 adapter 时 MUST 直接返回复用标记且不调用真实 runner，并回填 draft 候选投影。已完成步骤 MUST NOT 重排。

#### Scenario: done 检查点 + blocked Harness

- **WHEN** research 完成、draft 检查点 done 且会话对 draft 记录中断 unknown
- **THEN** restart 仅通过 runtime requeue draft、runner 零额外调用、委托 completed 且候选标题/摘要来自检查点
