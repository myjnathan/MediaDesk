# Change: 模型选择只读任务排期能力
## Why
模型能回答普通聊天及查询作品/委托，但看不到真实排期任务和提醒。
## Capabilities
### New Capabilities
- `assistant-tasks-list`: 受控 tasks.list 由宿主真实 schedule 服务查询并摘要。
## What Changes
- 路由动作增加 tasks.list；electron-shell 注入按当前账号读取的 deps.schedule.list。
- 摘要报告真实数量、最多前10目标的标题/业务状态/计划时间；不创建、完成、删除或修改任务。
## Impact
只读摘要；任务写操作、其他 API、真实模型与安装版 CUA 验收未完成。
