# Tasks

- [x] 15.1 在 F25 flows 明确真实 Electron E17，并扩展 smoke-library 自动移除断言
- [x] 15.2 处理点击引用后自动回创作区的导航时序，独立复核断言非假阳性
- [x] 15.3 静态门禁、独立 smoke 证据、完整 verify 与账本归档

验收证据（2026-12-23）：首跑因点击“引用依据”后 UI 自动回创作区导致原 `来源与授权` rail 不在 DOM 超时，补 `openSources()` 后再导航；复跑真实 Electron `smoke-library` 通过并输出自动移除派生引用说明。独立只读复核确认 ConversationPane 常驻、等待 chip detached/count0 非卸载假阳性、真实走 citeTopic→store→revoke 链路；旧仅 lib 前缀实现会残留 chip。边界：单文件夹 E2E 不能区分精确 folderIds 与旧 wiki 保守失效，该点由 provenance/confirm 单测覆盖。脚本与启动仅隔离本地资料库；最终完整 `./scripts/verify.sh` 以本轮结果为准，不代表真实账号撤权回执。
