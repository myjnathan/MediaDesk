# MediaDesk - Agent Engineering Contract

## 1. Stack & Multi-Surface Architecture Boundaries
- Primary stack: TypeScript (Node 24 erasable syntax) + Cross-platform Electron (`apps/desktop` for macOS & Windows) + Core packages (`packages/core`, `packages/server`, `packages/dsh-plugin`) + iOS client SDK (`apps/mobile-ios`) + License backend (`apps/license-server`).
- Strict architectural boundaries:
  - `packages/core/*` (and legacy `apps/desktop/src/adapters/*` during migration): **MUST NEVER import `electron`** or hardcode macOS-only paths. Core business logic must run identically in headless Node, Electron, DSH Plugin, and server environments.
  - `packages/core/src/adapters/*`: ONLY handle platform session protocols and parsing. NEVER import `billing`.
  - `packages/core/src/mcp-client/*`: External MCP client (Notion, Google Docs, etc.); inject auth tokens from `vault` at runtime only, never log or serialize raw MCP secrets.
  - `packages/server/*`: REST API & MCP gateway (binds `127.0.0.1` by default; LAN/iPhone pairing mode requires explicit Bearer token). Store API keys as SHA-256 hashes only.
  - `apps/desktop/src/renderer/*`: Must consume `design-tokens.css` variables (Apple Blue `#007aff`/`#0095ff` & Graphite; zero orange).

## 2. Standard Commands (Single Source of Truth)
- Typecheck: `npm run typecheck`
- Lint & boundaries: `npm run lint`
- Run tests: `npm test`
- Full local gate (mirrors CI; run before claiming done): `./scripts/verify.sh`

## 3. Anti-Slop & Safety Redlines
- **Laziness Protocol**: solve the target problem with minimal edits; do not refactor unrelated files.
- **No Slop Comments**: avoid "what" comments or patch explanations; keep only brief "why" comments when non-obvious.
- **No Defensive Swallowing**: never wrap logic in silent catch-all fallbacks (`catch {}`) that mask real errors.
- NEVER log platform cookies, session tokens, MCP OAuth/API tokens, LLM keys, or license signing keys.
- NEVER hardcode paid-feature bypass flags or production signing secrets.

## 4. Definition of Done (Prove It Works)
- Gate 0: keep `.ai/specs/00-prd-outline.md` and `.ai/specs/01-tech-baseline.md` approved.
- Gate 1: non-trivial features require an approved narrow `.ai/specs/<YYYY-MM-DD-slug>/spec.md` before writing production code.
- Before claiming completion, run `./scripts/verify.sh` (includes `lint`, `tsc --noEmit`, `npm test`, and secret scan) and report real results.
