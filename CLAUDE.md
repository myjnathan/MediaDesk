# Claude Code Project Rules

@AGENTS.md
@docs/product.md

## 本轮执行

先按 [交付地图](docs/factory/wbs.md#接手检查) 核对基线。读取 [#50](https://github.com/myjnathan/MediaDesk/issues/50) 和 [当前任务](docs/factory/tasks.md)，按 [角色与交接](docs/factory/agents/loop.md) 执行。只领取一个已分配、依赖就绪的工作包。没有角色或版本时先对账，禁止从旧功能列表自行领任务。

在独立工作树保留失败对照，执行对应测试。工程变更交接前运行 `./scripts/verify.sh`，报告未验项，不自行放行。遵守 `.ai/loc-baseline.json` 的文件大小约束。
