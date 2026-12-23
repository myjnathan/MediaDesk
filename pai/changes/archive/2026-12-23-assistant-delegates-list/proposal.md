# Change: 模型选择只读后台委托能力
## Why
通用聊天可查询已保存作品，但无法在 AI 决定下查看真实后台委托状态。
## Capabilities
### New Capabilities
- `assistant-delegates-list`: 模型选择 delegates.list，由宿主真实服务返回状态摘要。
## What Changes
- 路由合法动作增加 delegates.list；works 注入 Electron shell 的 delegates.listObserved 只读查询。
- 回答报告真实数量和前10个目标的业务状态；不调用故事模型、不修改控制状态。
## Impact
仅只读摘要；暂停/继续/撤权等 AI 控制动作未开放，真实模型与安装版 CUA 未验。
