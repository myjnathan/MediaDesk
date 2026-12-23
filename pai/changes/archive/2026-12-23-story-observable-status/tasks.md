# Tasks
- [x] 8.1 活动故事真实 Harness 状态只读路由
- [x] 8.2 渲染器 busy 状态显示与自停轮询
- [x] 8.3 独立复核、回归与状态记录

证据：story-status读真实HarnessSession；渲染器busy显示。复核发现结束后旧timer/响应可覆盖后续busy；runStory增唯一pollEpoch、outer try/finally，callback/response校验token，finally立即失效并clearInterval。二次复核发现重复/空调用提前增token会误停有效轮询，已改为仅取得操作所有权后申请token，finally只处理自有token。完整验证发现Node夹具无window，改用globalThis timer，故事确认/状态定向23/23回归；PAI strict31/31、lint/typecheck/knip、真实Electron smoke与完整verify8/8（235 tests：234 pass、1既有live skip）通过，复核关闭。
