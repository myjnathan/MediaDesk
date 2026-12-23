# Change: 收敛 README 与软件工厂文档中的 Build 当前阶段

## Why

`PROJECT_STATE.md` 已记录 #50 确认 Build 放行、本地基线 `main@a9fc20e` 与验收等级 `local_artifact`，但 README、文档地图、软件工厂文档入口和 WBS 页眉仍把当前阶段写成 `Validate`，规格与产品入口还保留“审核稿/草案”旧标签，让接手者误以为正式实现尚未获准。通用协作规则和历史验证记录中的 Validate 仍属有效语义，不应全局删除。

## What Changes

- 将 `README.md`、`docs/README.md`、`docs/factory/README.md`、`docs/factory/wbs.md` 的当前阶段文案更新为 `Build`，并指向 `PROJECT_STATE.md` 作为当前事实与验收等级来源。
- 将 `docs/factory/spec.md`、`docs/prd/README.md`、`docs/product.md` 中指向已批准规格的“审核稿/草案”改为当前规格名称；不改规格行为内容。
- 更新两个文档的 `updated` 日期；不改写 `r0-handoff.md` 历史记录、专项验证记录或“Validate 仅授权实验 / Build 才正式实现”的通用规则。
- 新增 `tests/docs-stage-consistency.test.ts`，先确认三处旧文案红灯，再约束当前阶段与状态文件一致，同时验证历史交接仍明确标记为历史并被文档目录链接。

## Capabilities

### New Capabilities
- `project-baseline`: 当前有效文档的阶段声明与 `PROJECT_STATE.md` 一致，历史记录保持明确历史身份。

### Modified Capabilities

## Impact

仅修改上述状态/入口文档并新增纯 Node 文档一致性测试；`PROJECT_STATE.md` 同步移除已完成事项的旧缺口并更新下一步；不改产品行为、IPC、权限、基线 SHA 或验收等级。
