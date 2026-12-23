# Tasks
- [x] 29.1 pauseExisting/current status pause、允许已启动 paused 步骤、显式 resume、revoke cancelExisting
- [x] 29.2 更新生命周期/真实 worker 暂停测试到原生语义
- [x] 29.3 完整验证、归档、状态与边界记录

证据：目标26测试全过，真实production worker暂停时未abort且checkpoint done；完整verify8/8、250 tests（249 pass、1既有live skip）、lint/typecheck/knip、Electron聊天/恢复烟雾通过。界面即时暂停提示、暂停早于会话建立专项、真实供应商与重打包未验。

补充（第30轮）：新增“创建后立即暂停，Harness 会话尚未建立/运行入口尚未调度”竞态测试。暂停后 waitForIdle 观察 native 快照 paused、research 仍 queued、runner调用0、无checkpoint；显式恢复才执行 research→draft 各一次并 completed。原“界面等待当前步骤”与真实供应商/重打包限制不变。
