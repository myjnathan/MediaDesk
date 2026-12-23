# Tasks

- [x] 3.1 H4-R3 flows、包装入口与 runtime 驱动实现
- [x] 3.2 故事业务剥离 Harness 手工事件并保留计费/确认/取消错误分类
- [x] 3.3 独立只读复核、完整回归与 Electron 验收

证据（2026-12-23）：`storyTools → story-runtime.runBilingualStory → driveStoryHarness → HarnessRuntime.run → executeBilingualStory`；业务函数不再调用任何 Harness API，driveStoryHarness 用真实 runtime 负责轮转/恢复/requeue/事件与summary。新增生产 storyTools spy recover/createSession/run、会话summary与清checkpoint；既有未知重开/confirm、已知失败、停止、discard、撤权、完成写失败、轮转/历史上限与后台回归通过。复核发现并修复：执行前 Harness 损坏/打开失败遗 pending 会误报付费确认，统一 cancel latest；corrupt 回归断言 cancelled、零模型调用、原字节保留，复核关闭。定向 40/40、lint/typecheck/knip、PAI strict 26/26、真实 Electron smoke 与完整 `./scripts/verify.sh` 8/8（219 tests：218 pass、1 既有 live skip）通过。旧 beginStoryHarness 仅低层测试夹具、生产 grep 无调用，后续清理。
