# MediaDesk - Agent Engineering Contract

开发、分派和评审前，先从[需求地图](docs/prd/README.md)找到对应 PRD，核对[跨模块约定](docs/prd/rules.md)、Issue 和回归编号。发现缺口主动提示，按任务授权补齐。

MediaDesk 2.0 按[已确认阶段计划](docs/factory/phase-a.md)推进。旧版迭代与实验编号仅供回归追溯。

## 1. Repository Map (Progressive Disclosure)
- **Required product contract**: read [docs/product.md](docs/product.md) before planning, coding or reviewing. Map each change to a user outcome, a failure case and observable evidence. Resolve conflicting legacy scope in planning before implementation. Preserve permission and release gates.
- **Immutable North Star (Read-Only for Workers)**: `.ai/PROJECT.md` — thesis, non-goals, OS/UI boundaries, OSS benchmarks, `0.1.1xx -> v1.0.0` exit gates.
- **Machine-Readable Feature Graph**: `.ai/features.json` — ordered backlog (`GC-*`, `FE-*`, `LIVE-*`, `COMP-*`, `PWA-*`, `DSH-*`, `PUB-*`); workers only flip `"passes": true` after verified E2E pass.
- **Shift Handoff Baton**: `.ai/progress.txt` — factual shift history and next unblocked target.
- **Role Prompts & Runner**: `.ai/prompts/{initializer,worker,reviewer,gc}.md`, orchestrated by `scripts/ai-loop.py`.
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
