# Tasks
- [x] 41.1 原句确认闸门、revoke解析/摘要与宿主状态资格
- [x] 41.2 单测与真实 Electron 暂停→继续→完成→原句撤权回归
- [x] 41.3 完整验证、归档、状态与边界记录

证据：路由18/18（弱确认/错标题回调0、原句同标题回调1、状态资格、已撤权拒绝）；真实Electron先暂停→释放→继续→完成保存候选→原句确认撤权，业务revoked且原生completed历史保持不可改写；完整verify8/8、256 tests（255 pass、1既有live skip）、lint/typecheck/knip通过。真实模型/新打包未验。

补充（第42轮）：重新dist:dir+签名，打包二进制据本规格扩smoke-packaged-assistant：真实打包委托完成保存摘要后，左侧原句确认撤权→业务revoked、原生completed历史保持；同会话保留暂停/继续、授权资料、只读列表、挂起路由停止恢复。工厂acceptance-loop补第38行与一致性断言；完整verify8/8、256 tests通过。仍为本地夹具/隔离release。

补充（第43轮）：加强对抗证据——本地受控模型在用户只说“请撤权…”时也故意返回 delegates.revoke；真实 Electron 与打包二进制均显示原句确认错误，真实委托仍 completed 未被撤权；随后发送精确原句才 revoked。两套脚本各增路由轮次并完整回归通过；模型仍是测试夹具，不代表真实模型抗提示稳定性。
