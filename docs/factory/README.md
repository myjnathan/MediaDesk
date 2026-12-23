---
created: 2026-12-21
updated: 2026-12-23
---

# MediaDesk 软件工厂文档地图

> [文档总入口](../README.md) · [总入口 Issue #50](https://github.com/myjnathan/MediaDesk/issues/50) · 当前阶段：`Build`（#50 已确认 Build 放行；本地基线 `main@a9fc20e`，验收等级 `local_artifact`；当前事实以 [PROJECT_STATE.md](../../PROJECT_STATE.md) 为准）

本目录按**渐进式披露**分为三层。新会话从 **L0/L1** 进入，除非需要回溯证据，不预读历史记录。

## L1 · 当前基线（执行与审核唯一入口）

| 文档 | 职责 | 何时读取 |
|---|---|---|
| [spec.md](spec.md) | 首版跨模块行为规格（V01–V06、U01–U05） | 审核、写测试或验收前 |
| [wbs.md](wbs.md) | 接手检查、成果树、依赖图与关键路径 | 每次接手、核对依赖或规划时 |
| [tasks.md](tasks.md) | 11 个工作包（#51–61，共 44 步）与专项承接 | 领取或复核单个工作包时 |
| [runs/r0-handoff.md](runs/r0-handoff.md) | R0（V01–V05）历史实验快照与恢复顺序 | 恢复 V01–V06 前对账 |
| [agents/README.md](agents/README.md) | 协作入口 → [loop.md](agents/loop.md) · [task.md](agents/task.md) · [MediaDesk-Agent.md](agents/MediaDesk-Agent.md) | 启动 Loop、派工或跨 Agent 交接 |

## L2 · 专项验证记录（按需查证）

| 路径 | 内容 | 当前定位 |
|---|---|---|
| [runs/p69-validation.md](runs/p69-validation.md) · [p69-l0.json](runs/p69-l0.json) | P6.9 首轮技术验证反例与 L0 数据 | 对照 V01–V05 初始失败基线 |

> 注：过程文件与旧实验归档（`a01-recovery.md`、`roadmap.md`、`mediadesk-v2.md`、`development.md`、`phase-a.md`、`f01-*`、`runs/10-*`、`runs/11-*`、`runs/14-*`）已清理。
