# Change: 路由模型调用取消传播
## Why
路由请求等待期间 story-stop 只取消故事控制器；路由继续等待或返回后可能进入后续工作流，且异常被误记 unknown。
## Capabilities
### New Capabilities
- `assistant-router-cancel`: stop 中止在途路由，取消检查点并丢弃过期响应，不进入故事或只读能力。
## What Changes
- workHandlers 为在途路由创建 AbortController；并发路由返回 REQUEST_CONFLICT；story-stop 先 abort 再调用故事 stop。
- 信号透传模型客户端与 guardedAssistantCompletion/routeAssistantIntention；信号取消标 cancelled，抛 EDIT_FAILED 明确停止。
## Impact
仅取消逻辑与确定性单测；真实供应商中断行为仍属外部未验，重新打包另记。
