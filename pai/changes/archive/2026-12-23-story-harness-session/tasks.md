# Tasks

- [x] 6.1 先写 H3 故事会话、runId、失败与损坏日志反例，确认红灯
- [x] 6.2 扩展检查点 runId 并实现 story-harness 日志/恢复控制
- [x] 6.3 接入真实 storyTools/story-bilingual，核对既有取消与计费语义
- [x] 6.4 回归 SQLite/既有故事测试、静态门禁与完整 verify
- [x] 6.5 独立只读复核问题关闭并归档

验收证据（2026-12-23）：先确认 `story-harness` 缺失红灯；新增 `tests/story-harness.test.ts` 6/6，经真实 `storyTools` 覆盖成功 runId/会话轮换与脱敏计数、已知布局失败自动重排、SQLite 重开后的未知失败无模型自动重试与 confirmRetry 同会话恢复、用户停止已知取消后免确认继续、手动改稿丢弃落定 cancelled/STORY_DISCARDED 后免确认继续、遗留 running 规范化与损坏日志零模型调用且保留 `{corrupt`。相关故事检查点/DeepSeek/后台 Harness 定向 21 项中 20 通过、1 项既有 live 显式 skip；lint/typecheck/knip 通过；完整 `./scripts/verify.sh` 8/8（187 tests：186 pass、1 既有 live 显式 skip）。独立只读复核发现“DISCARD 留 pending 检查点被下次门禁误判未知”缺陷，修复并复核关闭；无 worker/OS 沙箱、跨进程锁仍为明确边界。
