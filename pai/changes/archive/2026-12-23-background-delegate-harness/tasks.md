# Tasks

- [x] 2.1 核对现有后台委托回归与 H1 Harness 公共边界，冻结规格
- [x] 2.2 为真实服务新增 Harness 事件、迁移、显式恢复、暂停/损坏日志反例
- [x] 2.3 抽取执行器并接入 DelegateHarnessJournal，保持旧 IPC 与提醒行为
- [x] 2.4 回归现有后台生命周期/SQLite 测试，运行完整 verify
- [x] 2.5 独立只读复核问题关闭并归档

验收证据（2026-12-23）：`tests/background-harness.test.ts` 6/6、`background-lifecycle` + `story-checkpoint-recovery` 合计 23 项定向通过；完整 `./scripts/verify.sh` 8/8（174 tests：173 pass、1 既有真实模型显式 skip）。独立只读复核发现并已修复关闭：退出竞态下已返回的付费结果曾记成已知取消、旧完成检查点在 15 分钟 TTL 后被重新调用；分别补 host 级退出反例与推进时钟的过期迁移反例。复核确认未发现新阻断缺陷。
