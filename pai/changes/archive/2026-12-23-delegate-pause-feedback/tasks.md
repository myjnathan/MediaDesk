# Tasks
- [x] 32.1 原生暂停等待投影、状态/观察文本与持续轮询
- [x] 32.2 waiting/completed/unavailable 单测与 typecheck/lint
- [x] 32.3 完整验证、归档、状态与边界记录

证据：domain观察单测4/4（paused+running等待、completed后正常、unavailable不误报）；typecheck/lint/knip、完整verify8/8、252 tests（251 pass、1既有live skip）通过。未新增真实Electron点击暂停界面烟雾；真实供应商与新打包未验。

补充（第37轮）：新增真实 BackgroundDelegateService + Harness 集成投影测试，挂起真实 draft 后 native pause，listObserved 驱动等待文案；释放后 native completed、isNativePausePending 退出等待、业务保持 paused 至显式继续。观察测试5/5；仍为逻辑/服务集成，未新增界面点击烟雾。
