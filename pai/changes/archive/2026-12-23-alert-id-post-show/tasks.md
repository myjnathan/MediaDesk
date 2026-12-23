# Tasks

- [x] 23.1 flows H2-R4 与通知器/撤权红灯测试
- [x] 23.2 show 成功后占稳定 ID，electron-shell 接入；revoke 原子清 pending
- [x] 23.3 独立只读复核、定向回归、静态门禁与完整 verify

证据（2026-12-23）：adapter 首红实际 shown=[] 预期["标题"]；revoke 首红返回 alertPending=true 预期 undefined。修复后 createDesktopNotifier show 成功才占 ID，失败/unsupported 不占；electron-shell 使用该实现无旧 Set。revoke 单次转换清 pending 无二次写。新 adapter2 + boundary8 + harness6 + lifecycle10 =26/26，tsc/lint/knip 通过；delegate.ts398≤400、desktop-notification.ts23。独立只读复核确认 show 抛错不占 ID、electron-shell 真实接线、撤权返回/存储一致，无新反例；残余为外部通知与确认落盘的至少一次窗口及 Set 仅进程内/256上限。
