# Tasks

- [x] 23.4 flows H2-R5 与完成写盘失败红灯测试
- [x] 23.5 #complete 保存失败回滚并交 stop 保存错误
- [x] 23.6 独立复核、后台全回归、静态门禁与完整 verify

证据（2026-12-23）：新增包装存储红灯，完成保存抛错后 first.list status 实际 completed 预期 stopped。修复捕获原四字段恢复并重抛，stop 保存 stopped+错误；第二服务 resumeOnLaunch 零 runner 重跑复用候选投影，completed、pending清除，同一 id 通知恰一次。adapter2+boundary8+harness6+lifecycle10=26/26，tsc/lint/knip；background-delegate.ts398≤400。独立只读复核确认失败回滚→stop 保存→重启复用链，无新反例；其他状态转换普通存储失败不属本轮范围。
