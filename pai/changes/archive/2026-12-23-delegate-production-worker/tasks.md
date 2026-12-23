# Tasks

- [x] 5.1 H4-R5 flows、生产 worker 资源、shell 注入与宿主能力适配
- [x] 5.2 处理恶意能力调用/结果篡改与最小文件权限，补真实进程与暂停回归
- [x] 5.3 独立只读复核、构建清单、完整验证与状态更新

证据（2026-12-23）：生产 `harness-production-worker.mjs`经 vite emit 和 builder extraResources；shell resolve entry，后台 service/adapter 走 `executeDelegateStep`真实worker；宿主能力单次绑定、重读记录/账户/prior、只返回父进程保存结果，allowWorkspaceRead=false移除cwd读授权。复核发现错配/重复/结果篡改与cwd读根两缺陷均已修并回归：错配runner0，重复runner1且拒绝，篡改stdout返回宿主结果；bridge可无workspace读，直读ERR_ACCESS_DENIED。定向65/65、tsc/lint/knip、PAI strict28/28、worker build+manifest、真实Electron smoke与完整 `./scripts/verify.sh` 8/8（230 tests：229 pass、1既有live skip）通过，复核关闭。`npm run dist:dir`临时签名产物含 `Contents/Resources/harness-production-worker.mjs`（2246 bytes，与dist源同SHA-256 a97dd416…），`env -u ELECTRON_RUN_AS_NODE npm run smoke:packaged`通过。故事仍host runner、安装包内实际后台 UI路径与桌面状态未完成，不声明网络隔离。
