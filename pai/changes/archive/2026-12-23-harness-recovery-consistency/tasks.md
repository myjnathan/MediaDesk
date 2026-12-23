# Tasks

- [x] 9.1 加红灯测试：完成写失败重付费、completed 轮换、公开 resume 无需手工清理
- [x] 9.2 修复 H3 完成顺序与确定性后续会话；修复 H2 显式恢复检查点结算
- [x] 9.3 运行复核脚本、定向回归并同步架构/流程文档
- [x] 9.4 静态门禁、完整 verify 与独立复核关闭归档

验收证据（2026-12-23）：红灯三项：公开 resume 后 draft 调用数仍 1、完成写失败后检查点被清空、completed 会话重新打开被阻断。修复后：故事先持久化 `step.completed` 再清检查点，写失败保留检查点/runId 且自动重试保持 `modelCalls=2`，显式 confirm 才继续至 4；completed 未清理时按 `runId:next:1..64` 复用首个非 completed 会话；后台显式 resume 按 opId 将未知/pending 检查点落为 cancelled，去掉测试手工 clear 后成功恢复。41 项相关测试 40 pass、1 既有 live skip；复核者 /tmp 两脚本验证（clear 自动重试保持调用数 2；delegate 公开 resume 后调用数 2→3，持续失败则再次 stopped/blocked 非虚假 running）。独立只读复核两项原缺陷关闭、无新阻断。lint/typecheck/knip、PAI strict、完整 `./scripts/verify.sh` 8/8（189 tests：188 pass、1 既有 live 显式 skip）。剩余：故事 confirmRetry 尚无真实 renderer 显式入口/E2E，留待下一批。
