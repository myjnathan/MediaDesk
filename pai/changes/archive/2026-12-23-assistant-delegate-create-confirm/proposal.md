# Change: AI 创建付费后台委托须原句确认
## Why
创建委托会启动真实 research/draft 付费步骤；模型不能仅凭普通聊天意图创建。
## Capabilities
### New Capabilities
- `assistant-delegate-create-confirm`: 模型可表达 delegates.create，但用户原句须完整包含主题、平台与提醒开关才调用真实创建服务。
## What Changes
- 动作支持 draftId、platform仅xiaohongshu/x、candidateAlerts布尔；提示词给原句及映射。
- 路由生成确认句并与 message.trim 精确比较，不匹配在回调前失败；成功摘要如实“已创建、不会自动发布”。
- Electron 宿主调用真实 BackgroundDelegateService.create；不提供默认值、不自动补平台或提醒。
## Impact
仅单测与完整回归；未新增真实Electron聊天创建的端到端烟雾、真实模型/新打包验证。
