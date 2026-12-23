# Tasks
- [x] 12.1 受控模型 JSON 路由与 reply/story 分支
- [x] 12.2 工作流原始错误码传播与既有故事确认回归
- [x] 12.3 路由单元测试、完整验证与边界记录

证据：定向27/27（新6+故事确认10+故事Harness11），typecheck/lint通过。首次完整验证发现真实 Electron 故事烟雾夹具仍按旧协议直出故事，已为 smoke-story/recovery/bilingual/continuity/search-relevance 的本地模型夹具增加受控路由决定；恢复测试分别统计路由与直接故事请求，故障注入只作用于直接故事请求，未知检查点仍零重复故事调用。最终完整verify8/8、241 tests（240 pass、1既有live skip）、lint/typecheck/knip通过。仍未接其他业务API，未用真实模型/CUA新构建实测普通聊天。

补充（2026-12-23 第13轮）：新增 `scripts/smoke-assistant-chat.mjs` 并加入 `smoke-e2e.sh`。在隔离真实 Electron 窗口经左侧原生输入框发送普通知识问答，受控本地模型只收到一次无 tools 的路由请求；界面直接出现助手回答，输入恢复可用，不出现故事 result、不打开作品、biligual-list 为空，零 page/console error。此项为受控模型下新构建 Electron 实测，不等同安装版真实模型 CUA 验收。
