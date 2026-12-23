# Tasks

- [x] 4.1 核对 PROJECT_STATE 与 README/软件工厂/WBS 的阶段冲突
- [x] 4.2 新增并运行文档阶段一致性反例，确认红灯
- [x] 4.3 仅收敛当前入口文案并保留历史与通用规则
- [x] 4.4 回归定向测试、静态门禁与完整 verify
- [x] 4.5 独立只读复核并归档

验收证据（2026-12-23）：`tests/docs-stage-consistency.test.ts` 先红后绿 2/2；独立只读复核先后指出 `docs/README.md` 旧阶段叙事、`PROJECT_STATE.md` 自身旧缺口/下一步失实、测试对 `main@a9fc20e`/`local_artifact`/非 `product` 边界断言不足，以及 `docs/product.md`、规格入口“审核稿/草案”与 Loop 待办残留，均已修复并复核关闭。完整 `./scripts/verify.sh` 8/8（179 tests：178 pass、1 既有真实模型显式 skip）。历史 `r0-handoff.md` 与通用 Validate/Build 规则未改。
