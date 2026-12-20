# MediaDesk 研发协作

[需求地图](../../prd/README.md) · [通用开发约定](MediaDesk-Agent.md) · [Agy 启动指令](agy.md) · [Claude Code 任务卡](claude-code.md)

文档评审不触发开发。以下命令只在明确恢复研发后，由项目负责人在包含本版 PRD 的 MediaDesk 仓库根目录执行。已有调度会话时把 [agy.md](agy.md) 发给原会话，避免重复启动。

```sh
agy -i "$(cat docs/factory/agents/agy.md)"
```

Agy 调度，Claude Code 实现，独立会话或隔离工具验收。分工仅用于本项目。执行者不能自行关闭整项需求，交付权限以用户授权为准。开发与验收的示例输入分开管理，禁止把隐藏样本放入开发任务卡。
