---
created: 2026-12-21
updated: 2026-12-23
---

# MediaDesk 文档地图

**当前阶段：Build。** 按 #50 已确认范围继续首版开发与本地验收；验收等级 `local_artifact`，真实模型、平台账号与真人采用仍待外部证据。当前事实以 [PROJECT_STATE.md](../PROJECT_STATE.md) 为准。新会话从[交接检查](factory/wbs.md#接手检查)开始。即使有完整任务卡，也要先确认当前阶段、候选与授权。

| 要回答的问题 | 唯一维护位置 |
|---|---|
| 为什么做、服务谁、哪些假设还未验证 | [调研与决策](discovery/README.md) → [定位](discovery/strategy.md) → [验证](discovery/validation.md) |
| 首版交付到哪里 | [产品定义](product.md) · [P4](discovery/definition.md) · [资料库 P4.1](discovery/library-definition.md) |
| 怎么判断做对了 | [首版 Spec](factory/spec.md) 串起跨模块结果。详细行为查 [P5 验收地图](prd/p5-review.md)、[通用规则](prd/rules.md)和[交互原型](prd/studio/index.html) |
| 代码边界与迁移怎么定 | [P6 架构及分册](architecture/README.md) · [技术验证](architecture/migration.md) |
| 谁负责、先做什么、怎么验 | [工厂索引](factory/README.md) → [WBS](factory/wbs.md) → [工作包与步骤](factory/tasks.md) → [单项任务卡](factory/agents/task.md) |
| 上轮停在哪里 | [#50](https://github.com/myjnathan/MediaDesk/issues/50) 及对应 Issue 维护最新决定。[R0 交接](factory/runs/r0-handoff.md)只记录已知证据及缺口 |
| 如何继续和交付 | [通用协作](factory/agents/README.md) · [工程验收](architecture/engineering.md) · [发版](release.md) |

## 只读必要部分

- **审核**　先读 Spec、依赖图和 R0。重点确认本地交付与真实平台的分界、未决动作如何恢复、哪些证据才能转入正式开发。
- **执行**　沿当前 Issue 只展开一个工作包的规格行、四个步骤和所引用的 PRD 与技术章节。验收方另持留样。
- **回溯**　历史研究和旧阶段文档已清理，A–E 专项归属见[专项承接](factory/tasks.md#专项承接)。不按旧编号另开一条队列。

没有前文时，先交回任务编号、已核实版本、最后有证据的步骤、未决动作和下一项安全操作。文档与 Issue 冲突时列明差异，由调度者核对。缺失证据不能按“未做”处理。
