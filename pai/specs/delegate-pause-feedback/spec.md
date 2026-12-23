# Capability: delegate-pause-feedback

## Purpose

Truthfully show that native pause has been requested while an already-started paid step is still running.

## Requirements

### Requirement: 仅在原生 paused 且有 running 步骤时显示等待

isNativePausePending MUST 仅在 Harness 可读、status paused 且存在 running 步骤时为真；completed、blocked 或 unavailable MUST 不显示等待。
#### Scenario: 原生步骤仍在执行
- **WHEN** business paused、Harness paused、draft running
- **THEN** 状态为“暂停请求已接收 · 等待当前步骤完成”，观察文本注明等待

### Requirement: 等待态持续观察并最终回到真实状态

TasksWorkspace SHALL 在等待态继续轮询 delegate-list；步骤结算后 MUST 展示真实原生观察，不得声称已立即中止请求。
#### Scenario: 结算后
- **WHEN** Harness status 变 completed 或 unavailable
- **THEN** isNativePausePending 为 false，状态不再宣称步骤运行中

### Requirement: 范围声明

文档 MUST 明示本轮为投影、轮询与单测，不宣称新增界面端到端暂停烟雾或真供应商验证。
#### Scenario: 边界核对
- **WHEN** 汇总结果
- **THEN** 明示真实 Electron 暂停点击、真模型与新打包未验
