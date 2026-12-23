# Tasks

- [x] 4.1 H4-R4 flows 与 worker/runtime 能力桥契约
- [x] 4.2 实现 IPC allowlist、预算、错误与取消；补真实子进程和 runtime 集成回归
- [x] 4.3 独立只读复核、静态/完整回归与 Electron 验收

证据（2026-12-23）：core worker/runtime 增可选 capabilities allowlist，显式注册才启用 IPC 和 bridge env flag；父进程校验协议/重复requestId/预算、执行真实 handler 并传递生命周期 signal，错误保留 unknown。真实权限子进程桥测试证明宿主密钥返回但不在worker env、unlisted拒绝、typed unknown、abort取消宿主handler、cap输入超限零handler、runtime default worker两步宿主调用持久化answer42。复核发现并修复“同步toJSON abort关闭竞态”：序列化后spawn前重查aborted；回归workspace-write append+同步abort断言known WORKER_ABORTED且未写marker，复核关闭。定向35/35、lint/typecheck/knip、PAI strict27/27、真实Electron smoke与完整 `./scripts/verify.sh` 8/8（224 tests：223 pass、1 既有 live skip）通过。实际生产能力 worker 接线、桌面状态与外部验收仍后续，bridge不宣称网络隔离。
