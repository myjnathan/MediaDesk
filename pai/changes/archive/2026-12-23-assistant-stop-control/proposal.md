# Change: 左侧提交栏显示真实停止控制
## Why
路由取消已接后端但左侧 busy 时只有禁用发送图标，用户没有可见停止入口。
## Capabilities
### New Capabilities
- `assistant-stop-control`: busy 时显示停止按钮发送 story-stop，真实 Electron 验证取消挂起路由并可继续问答。
## What Changes
- AppState/WorkOperations 增 stopCurrentOperation，仅 busy 时调用 studio:works story-stop。
- ConversationPane busy 显示 Square 停止按钮 aria-label 停止生成；空闲恢复发送按钮。
- smoke-assistant-chat 增 holdRoute 挂起路由轮次，点击停止后断言 HTTP 请求中止、UI显示已停止、busy退出、无作品，再同消息重问成功。
## Impact
仅界面控制与取消验证；暂停/恢复等其它操作未新增，真实供应商与打包复测另记。
