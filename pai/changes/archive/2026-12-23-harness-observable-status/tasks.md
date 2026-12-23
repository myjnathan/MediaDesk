# Tasks

- [x] 6.1 后台真实 Harness 只读观测与 IPC 接线
- [x] 6.2 任务页可见状态、运行轮询与损坏降级
- [x] 6.3 独立只读复核、完整验证与状态归档

证据（2026-12-23）：Journal.observe读真实session映射步骤状态/attempts/unknown，损坏降级code不泄详情；listObserved附在委托副本，Electron列表及操作响应使用；任务页显示可见文案并仅运行中轮询。复核发现跨账号/乱序轮询覆盖反例，抽出active+sequence poller cleanup stop，新增测试均已验证旧A不覆盖B、旧B不覆盖新B；复核关闭。定向29/29、lint/typecheck/knip、PAI strict29/29、真实Electron smoke与完整 `./scripts/verify.sh` 8/8（233 tests：232 pass、1既有live skip）通过。
