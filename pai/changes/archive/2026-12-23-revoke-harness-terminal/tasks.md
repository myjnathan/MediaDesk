# Tasks

- [x] 7.1 撤权路径调用 runtime.cancel 并补真实 worker 终态回归
- [x] 7.2 独立只读复核、完整验证与状态更新

证据：运行中真实 worker撤权→宿主signal abort、checkpoint cancelled、session cancelled、resume保持revoked。复核发现启动/预循环提前return跳过cancel反例；改为opened快照+finally统一revoke收尾（recover最新，completed/cancelled不改写，错误host.onError），新增延迟open read撤权后零runner/cancelled回归。定向19/19 tsc/lint，PAI strict30/30，完整verify8/8（235 tests：234 pass、1既有live skip）通过，复核关闭。
