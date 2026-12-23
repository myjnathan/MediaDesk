# Tasks
- [x] 24.1 library.recall 解析限制、宿主账号注入与安全摘要
- [x] 24.2 命中/无命中/非法/缺失与真实Electron空库轮次
- [x] 24.3 完整验证、归档、状态与边界记录

证据：路由单测15/15（解析/有命中安全摘要/无命中/非法/缺失/零故事）；真实Electron隔离空库轮次通过，七个模型请求均无tools、无故事result/保存；完整verify8/8、250 tests（249 pass、1既有live skip）、lint/typecheck/knip通过。只验证空库，真实资料命中授权与真实模型/新打包未验。

补充（第25轮）：`smoke-assistant-chat.mjs` 在隔离 home 创建 `授权阅读资料/阅读笔记.md`（含“阅读方法／间隔重复”），通过真实 `creator:library attach` 授权后由 AI 选择 library.recall；真实 Electron 界面出现“在已授权资料中找到…”且摘录含“间隔重复”，仍仅路由模型调用、零故事工具/结果/保存。为空库之外补上真实授权磁盘资料命中路径；真实供应商模型与新打包仍未验。
