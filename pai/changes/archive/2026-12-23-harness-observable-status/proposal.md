# Change: 桌面任务页显示真实 Harness 执行状态

## Why

后台已有真实 runtime 调度和状态，但桌面只有委托业务状态，用户无法区分运行、阻塞、未知与具体步骤。H4-R6 增加只读观测。

## What Changes

- Journal.observe 真正加载 HarnessSession，映射 status/steps/attempts/unknown；缺失 null，其他读取错误为 unavailable code。
- BackgroundDelegateService.listObserved 在返回副本附着观测；Electron delegate 列表与操作响应用该视图。
- 任务页显示文案，运行中或活跃委托每秒刷新；不新增直接 Harness 控制按钮。
- 验证真实 running/completed、损坏降级、不泄错误详情。

## Capabilities

### New Capabilities
- `harness-observable-status`: 桌面任务列表暴露真实 Harness 状态并容忍日志缺失/损坏。

## Impact

改后台只读接口、任务页面和回归。当前暂停/撤权仍走委托业务控制，直接 Harness cancelled/resume 语义与故事状态展示未接入。
