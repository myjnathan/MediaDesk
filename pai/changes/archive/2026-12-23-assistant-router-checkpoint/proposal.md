# Change: 通用聊天路由共享检查点与未知确认
## Why
路由模型调用是计费请求。异常退出或失败若未记录，会自动重复请求；独立实例又会覆盖共享检查点快照。
## Capabilities
### New Capabilities
- `assistant-router-checkpoint`: 路由调用使用工作协调器唯一共享检查点、独立键空间与未知结果确认。
## What Changes
- workHandlers 只创建一个检查点实例，同一实例注入 storyTools 与 assistant-chat。
- 路由键为 assistant-router:哈希（当前账号+规范消息）；调用前 allocate，完成标 done，抛错标 unknown。
- unknown/pending 未确认时返回 CONFIRM_RETRY_REQUIRED；明确确认取消旧操作后新建；成功后的主动重复提问允许新操作。
## Impact
仅路由模型请求持久状态；未实现路由取消令牌或进程内流式中断，真实供应商与打包重新验收另记。
