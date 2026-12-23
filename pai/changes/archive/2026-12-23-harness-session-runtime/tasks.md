# Tasks

- [x] 1.1 核对 DSH session/sandbox/worker 设计与 MediaDesk 现有恢复机制，冻结能力增量
- [x] 1.2 先写 session 事件日志、未知恢复和 sandbox/worker 反例测试并确认红灯
- [x] 1.3 实现 core Harness 类型、会话日志、沙箱策略、worker 客户端和运行时
- [x] 1.4 用真实 Node 子进程、文件系统权限和持久化驱动验证暂停/恢复/取消/未知重试
- [x] 1.5 运行 lint、typecheck、完整 verify 并记录未验边界，独立复核后归档

验收证据（2026-12-23）：`node --test tests/harness-*.test.ts` 18/18；完整 `./scripts/verify.sh` 8/8（168 tests：167 pass、1 既有真实模型显式 skip）。独立只读复核指出跨运行时并发、活动执行期间 recover、blocked 取消/失败重排、暂停完成最后一步、通配符权限和入口可写等问题，均已补反例测试与修复并复核关闭；跨进程写锁、网络/OS 级沙箱与 Windows 进程树回收保留为未验边界。
