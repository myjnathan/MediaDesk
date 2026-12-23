# Tasks
- [x] 20.1 唯一共享检查点实例与独立路由键
- [x] 20.2 pending/unknown 确认门禁、完成标记与主动重复提问
- [x] 20.3 完整验证、归档、状态与边界记录

证据：路由单测12/12，覆盖unknown无自动二次调用、明确确认仅一次成功、done后主动重复提问新op、pending未确认不发新调用；真实Electron恢复SIGKILL/未知/确认重试/撤权与普通聊天四轮通过；完整verify8/8、247 tests（246 pass、1既有live skip）、lint/typecheck/knip通过。路由取消令牌、真实供应商与新打包实测未完成。
