# Tasks
- [x] 21.1 活动路由 AbortController、stop 传播与并发冲突
- [x] 21.2 cancelled 状态、晚到响应丢弃与零后续调用单测
- [x] 21.3 完整验证、归档、状态与边界记录

证据：路由单测14/14，新增请求中abort→cancelled/明确EDIT_FAILED/后续同消息新op，以及模型晚到触发abort仍零故事与只读调用；typecheck/lint/knip、真实Electron普通聊天与恢复、完整verify8/8（249 tests：248 pass、1既有live skip）通过。真实供应商中断与新打包未验。
