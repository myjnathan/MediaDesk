# MediaDesk - Agent Engineering Contract

> [工程交付地图与领取顺序](docs/factory/wbs.md) · 首版为小红书中文与英文 X。旧 A–E 专项保留验收终点，先对照 #50 和当前工作包，不按历史排期直接派工。

开发、分派和评审前，先从[需求地图](docs/prd/README.md)找到对应 PRD，核对[跨模块约定](docs/prd/rules.md)、Issue 和回归编号。发现缺口主动提示，按任务授权补齐。

首版按 [#50](https://github.com/myjnathan/MediaDesk/issues/50) 和 [任务卡](docs/factory/tasks.md) 领取。先执行 [基线核对](docs/factory/wbs.md#接手检查)，再根据授权和证据决定能否执行。[旧阶段计划](docs/factory/phase-a.md)保留专项验收条件。

## 当前规格与并行开发入口

- 新需求和任务以 `openspec/changes/` 下的 OpenSpec 账本为权威；当前活动变更是 `v03-official-workbench-parity`。先读 OpenSpec apply 指令再领取任务。
- 规格校验通过 PAI 固定的原版 CLI：`python3 /Users/beansmac/PAI/bin/pai-upstreams openspec validate <change> --strict`。`pai/changes/` 只保留历史追溯，不再新建或双写。
- 集群执行由上游 Agent Orchestrator 承载，PAI 只提供工作单和独立验收约束；PR 合并、工程绿灯和 Agent 自报都不替代本文件门禁、完整验证及产品验收。

## 1. Repository Map (Progressive Disclosure)
- **Required product contract**: read [docs/product.md](docs/product.md) before planning, coding or reviewing. Map each change to a user outcome, a failure case and observable evidence. Resolve conflicting legacy scope in planning before implementation. Preserve permission and release gates.
- **Immutable North Star (Read-Only for Workers)**: `.ai/PROJECT.md` — thesis, non-goals, OS/UI boundaries, OSS benchmarks, `0.1.1xx -> v1.0.0` exit gates.
- **旧迭代记录**　`.ai/features.json` 和 `.ai/progress.txt` 仅供回归追溯，不从中领任务，不改历史通过标记。
- **持续研发**：明确启动时按[通用 Loop 方案](docs/factory/agents/loop.md)先发现候选并询问角色分工。现有单一执行器脚本和旧任务清单仅供参考，不预设平台或自动启用。
- **Legacy Reference Specs**: `.ai/specs/{00-prd-full,01-tech-baseline,02-macos-ui-v7-reference,03-real-capabilities-oss-reference}.md`.

## 2. Architecture Boundaries & Standard Commands
- Primary stack: TypeScript (Node 24 erasable syntax) + Electron (`apps/desktop`, using `electron-vite` + React 19 + Zustand) + `packages/core`.
- `packages/core/*` **MUST NEVER import `electron`**. `adapters/*` **MUST NEVER import `billing`**. `packages/server/*` **MUST NEVER bind `0.0.0.0`**.
- `apps/desktop/src/renderer/*` must consume `design-tokens.css` variables (`#007aff`/`#0095ff` & Graphite; zero orange) and obey `stringers` Craft Floor (no nested cards, consistent vector icons, zero emoji icons).
- Commands: `npm run lint` | `npm run typecheck` | `npm test` | `npm run build` | `./scripts/verify.sh` | `python3 scripts/ai-loop.py status`.

## 3. Golden Principles (Non-Negotiable Invariants)
- **File Size Budget**: source files `<= 400` lines; test files `<= 500` lines; temporary `.ai/loc-baseline.json` ratchet strictly forbids any growth until cleared.
- **Adopt-First**: reuse verified patterns from OSS entries in `.ai/PROJECT.md`; never hallucinate external APIs.
- **No Stubs / No Silent Catch**: never return fake replies, placeholder handlers pretending to work, or empty `catch {}` blocks; never bypass CAPTCHA/auth checks; never log secrets or tokens.
- **Verification Discipline**: run `./scripts/verify.sh` (including E2E smoke once enabled) after final edits before updating `.ai/features.json` or `.ai/progress.txt`.
