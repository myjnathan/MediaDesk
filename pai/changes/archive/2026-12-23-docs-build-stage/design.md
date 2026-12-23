# Design: Docs stage convergence

## 单一事实来源

- `PROJECT_STATE.md` 的 `phase: build`、`acceptance_level: local_artifact` 与 #50 Build 放行记录是当前事实。
- README 的状态摘要、`docs/README.md`、`docs/factory/README.md` 页眉、`docs/factory/wbs.md` 页眉仅引用该事实，不另写一套阶段历史；`PROJECT_STATE.md` 移除已完成的文案缺口并更新下一步。
- `docs/factory/spec.md`、`docs/prd/README.md`、`docs/product.md` 只移除已批准规格的“审核稿/草案”标签，保留行为内容。

## 不改写范围

- 历史文件 `docs/factory/runs/r0-handoff.md` 保持原文。
- `docs/factory/agents/loop.md`、`agents/task.md` 中的 Validate/Build 是通用工作包模板与规则，不是当前阶段声明。
- 不改 `PROJECT_STATE.md` 的 approved baseline、验收等级或完成定义。

## 验证

- `tests/docs-stage-consistency.test.ts` 纯 Node 读取四份有效文档与历史交接：先红（旧文案），改后绿。
- 独立只读复核核对三处入口、通用规则与历史材料边界；完整 `./scripts/verify.sh` 作为最终门禁。
