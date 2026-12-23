# story-observable-status Specification

## Purpose
Show truthful persisted Harness progress during real story generation.

## ADDED Requirements
### Requirement: 故事进行中读取真实 Harness 状态

活动故事 SHALL 经只读 story-status 返回真实会话状态和步骤；busy 结束后 MUST 停止更新，不得将本地 busy 冒充持久状态。

#### Scenario: 生成进行中与结束

- **WHEN** 故事请求 busy 且 Harness 会话存在
- **THEN** 渲染器状态文案取该会话状态/步骤；离开 busy 后轮询停止且旧 epoch 响应不写入

### Requirement: 只读范围

本切片 MUST 不宣称故事已迁生产 worker 或提供 Harness 原生控制。

#### Scenario: 边界

- **WHEN** 核对工作与文档
- **THEN** 只新增查询路由和显示，原有生成执行与计费门禁保持
