# Tasks

- [x] 21.1 flows H2-R3 与首次失败补发红灯测试
- [x] 21.2 持久 alertPending/启动补发/稳定 id 与适配器
- [x] 21.3 独立复核竞态：最终锁内复验、确认失败回滚、测试/静态/完整 verify

验收证据（2026-12-23）：首条红灯复现 notify 抛错后 alertedAt 被写、pending 无从补发；初修加三组测试后又由独立复核指出两竞态，新增红灯实际 notify=1（预期0）与确认保存失败后内存 pending=undefined（预期true）。最终 `#deliverAlert` 最终锁内复验记录/账户/开关/状态并锁内 await 生产同步 notify，成功才写 ack；保存抛错恢复原 alertedAt/pending/updatedAt；取消/静音/撤权共享锁线性化。生产 electron-shell 透传稳定 `background-delegate:<id>`，非测试不支持通知抛错，进程内按 id 去重≤256；适配器失败保留 pending，resumeOnLaunch 补偿不重跑 runner。boundary6+background-harness6+background-lifecycle10=22/22、tsc/lint/knip通过；独立只读复核两反例关闭无新反例；delegate.ts399行。残余: 外部已展示与本地ack之间崩溃/写盘失败按at-least-once，外层按稳定id幂等，去重Set仅当前进程；notify不得回调同一服务。完整verify/PAI strict以本轮最终结果为准。
