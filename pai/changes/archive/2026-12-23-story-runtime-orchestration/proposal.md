# Change: 故事生成由 HarnessRuntime 真实调度

## Why

H4-R1/R2 只迁后台委托；故事工具仍由 `runBilingualStory` 手工写入 Harness 步骤。H4-R3 使生产 `storyTools → runBilingualStory` 经真实 `HarnessRuntime` 创建、轮转、恢复、显式重排并运行整个生成，业务代码只负责检索、模型、校验与计费检查点。

## What Changes

- `story-runtime.ts` 成为生产包装入口：校验 signal/附件，启动计费检查点并把带 identity 的 operation 注入业务；调用 `driveStoryHarness`；仅 runtime completed 后清理 checkpoint。
- `story-bilingual.ts` 改导出 `executeBilingualStory(material, initialOp)`；移除全部 Harness 调用和手工成功/失败事件，成功只返回数据，DISCARD/CANCELLED/已知/未知错误转 `StoryExecutionError` 保留原异常和分类。
- `story-harness.ts` 新增 `driveStoryHarness`：真实 `HarnessRuntime` runner 执行业务，core 负责创建/轮转、recover 遗留 running、显式/已知失败 requeue、run、completed summary、failed/unknown 持久化和阻塞；core 写盘异常按是否已执行交回计费 unknown/cancel。
- `storyTools` 改导入 `story-runtime`。旧 `beginStoryHarness` 仅现有低层测试仍引用，已无生产调用，后续清理。

## Capabilities

### New Capabilities
- `story-runtime-orchestration`: 故事真实生成由 HarnessRuntime 调度并保留计费分类、确认重试、轮转与结果投影。

### Modified Capabilities

## Impact

改故事主链路、新增包装/错误类型与综合回归；无 UI/模型协议/提醒 outbox 变化。生产 worker/主机能力桥、桌面状态与旧低层夹具清理留后续；真实模型/账号仍外部未验。
