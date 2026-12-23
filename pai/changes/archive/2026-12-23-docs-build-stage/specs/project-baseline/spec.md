# project-baseline Specification

## Purpose

Keep active project-entry documents truthful about the current delivery stage while preserving historical evidence and generic phase rules.

## ADDED Requirements

### Requirement: 当前有效入口的阶段声明必须服从状态文件

当前有效的 `README.md`、`docs/README.md`、`docs/factory/README.md`、`docs/factory/wbs.md` SHALL 将当前阶段声明为 `Build`，并 SHALL NOT 继续把 `Validate` 写为当前阶段、声明“本版范围为 Validate”或保留“审核稿待审/代码未进入主线”叙事。当 `PROJECT_STATE.md` 的阶段为 `build` 时，入口 SHALL 保留验收等级 `local_artifact` 的边界，不把 Build 阶段误述为真实模型、平台账号或真人采用已验收；产品/规格入口 SHALL 使用已批准的“首版行为规格”名称而非“审核稿/草案”。

#### Scenario: 接手者读取项目入口

- **WHEN** 接手者依据 `PROJECT_STATE.md` 的 `phase: build` 检查 README、文档地图、软件工厂文档入口、WBS、产品定义与规格入口
- **THEN** 状态入口均声明当前阶段为 Build，不再出现“当前阶段：Validate”“本版范围为 Validate”、待同步审核稿 `3666047` 或“只核对规格、代码未进入主线”；软件工厂入口、WBS 与文档地图指向 `PROJECT_STATE.md`；产品/规格入口不再称已批准规格为审核稿或草案

#### Scenario: 通用阶段规则与历史材料

- **WHEN** 检查仍包含 Validate 字样的其他材料
- **THEN** 它们仅可为“Validate 仅可做授权实验 / Build 才能正式实现”的通用协作规则，或明确标记为历史记录的验证交接；`r0-handoff.md` 保留其历史说明，软件工厂目录继续链接它

#### Scenario: 状态与 Loop 检查点只留下真实未完成项

- **WHEN** 入口阶段文案收敛完成并记录证据
- **THEN** `PROJECT_STATE.md` 不再把该文案收敛列为下一步或未验缺口，`acceptance-loop.md` 将其标为已完成归档，下一项仅为 F20 等真实剩余工作
