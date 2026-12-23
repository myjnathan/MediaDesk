# Tasks

- [x] 3.1 先写 `docs/prd/flows.md` F24 流程、矩阵与可达性边界
- [x] 3.2 新增 L1 反例并确认红灯
- [x] 3.3 实现 `describeWorkFormat`、作品行语义图标/短标签与样式
- [x] 3.4 新增真实入口 E2E，检查宽窄窗口与详情并运行完整 verify
- [x] 3.5 独立只读复核并归档

验收证据（2026-12-23）：L1 先观察到缺失导出红灯，实现后 `tests/work-format.test.ts` 3/3；`scripts/smoke-works-formats.mjs` 经正式 `bilingual-save` 保存 gallery/mixed 两份合法作品，在隔离 Electron 断言四类语义矩阵中的当前可达两类、SVG 类名、可见短标签、无障碍精确名称、待审核徽标、收藏按下态、960×640 标签边界与详情跳转；查看看板 1280×840/960×640 截图。独立只读复核确认无阻断缺陷，并指出 L1 对排序/搜索字段断言不足与 E2E 未测收藏/徽标；均已补强。完整 `./scripts/verify.sh` 8/8（177 tests：176 pass、1 既有真实模型显式 skip）。剩余：`thread`/`single` 图标映射在正式保存契约下不可达 E2E，仅代码审阅与领域测试覆盖。
