# MediaDesk - Agent Engineering Contract

## 1. Repository Map (Progressive Disclosure)
- **Immutable North Star (Read-Only for Workers)**: `.ai/PROJECT.md` — thesis, non-goals, OS/UI boundaries, OSS benchmarks, `0.1.1xx -> v1.0.0` exit gates.
- **Machine-Readable Feature Graph**: `.ai/features.json` — ordered backlog (`GC-*`, `FE-*`, `LIVE-*`, `COMP-*`, `PWA-*`, `DSH-*`, `PUB-*`); workers only flip `"passes": true` after verified E2E pass.
- **Shift Handoff Baton**: `.ai/progress.txt` — factual shift history and next unblocked target.
- **Role Prompts & Runner**: `.ai/prompts/{initializer,worker,reviewer,gc}.md`, orchestrated by `scripts/ai-loop.py`.
- **Legacy Reference Specs**: `.ai/specs/{00-prd-full,01-tech-baseline,02-macos-ui-v7-reference,03-real-capabilities-oss-reference}.md`.

## 2. Architecture Boundaries & Standard Commands
- Primary stack: TypeScript (Node 24 erasable syntax) + Electron (`apps/desktop`, migrating renderer via Route A to `electron-vite` + React 19 + Zustand) + `packages/{core,server,dsh-plugin}` + `apps/mobile-ios`.
- `packages/core/*` **MUST NEVER import `electron`**. `adapters/*` **MUST NEVER import `billing`**. `packages/server/*` **MUST NEVER bind `0.0.0.0`**.
- `apps/desktop/src/renderer/*` must consume `design-tokens.css` variables (`#007aff`/`#0095ff` & Graphite; zero orange) and obey `stringers` Craft Floor (no nested cards, consistent vector icons, zero emoji icons).
- Commands: `npm run lint` | `npm run typecheck` | `npm test` | `npm run build` | `./scripts/verify.sh` | `python3 scripts/ai-loop.py status`.

## 3. Golden Principles (Non-Negotiable Invariants)
- **File Size Budget**: source files `<= 400` lines; test files `<= 500` lines; temporary `.ai/loc-baseline.json` ratchet strictly forbids any growth until cleared.
- **Adopt-First**: reuse verified patterns from OSS entries in `.ai/PROJECT.md`; never hallucinate external APIs.
- **No Stubs / No Silent Catch**: never return fake replies, placeholder handlers pretending to work, or empty `catch {}` blocks; never bypass CAPTCHA/auth checks; never log secrets or tokens.
- **Verification Discipline**: run `./scripts/verify.sh` (including E2E smoke once enabled) after final edits before updating `.ai/features.json` or `.ai/progress.txt`.
