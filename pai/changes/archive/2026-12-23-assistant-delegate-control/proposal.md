# Change: AI 可逆暂停与继续后台委托
## Why
通用聊天已能查委托，但用户无法让 AI 按明确主题请求既有原生暂停/恢复，仍要手动切任务页。
## Capabilities
### New Capabilities
- `assistant-delegate-control`: 模型仅能按明确主题选择 delegates.pause/resume，宿主按当前账号唯一匹配并调用原生服务。
## What Changes
- Decision 增独立 pause/resume 动作、非空 draftId 最长120；提示词明确需用户明确指定主题。
- electron-shell 仅 active 可暂停、paused/stopped 可继续；同名/无匹配/状态竞态明确失败，不开放 revoke/create。
- 摘要如实说明暂停请求与等待当前步骤，恢复显示真实返回状态；纯路由测试验证。
## Impact
可逆控制接入单次路由，未新增界面端到端委托操作烟雾、确认令牌或真实模型/新打包验证。
