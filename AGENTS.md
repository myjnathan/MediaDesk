# CreatorHub Desktop - Agent Engineering Contract

## 1. Stack & Module Boundaries
- Primary stack: Electron + TypeScript (Desktop client in `apps/desktop`) + Lightweight Node/TypeScript License & Subscription backend (`apps/license-server`).
- Strict architectural boundaries:
  - `apps/desktop/src/adapters/*`: Platform adapters for Douyin, Xiaohongshu, WeChat Official Accounts, WeChat Channels, Woshipm, Sspai, Uisdc, and X. ONLY handle session login, data fetch, and publishing protocols. NEVER read license private keys or bypass billing checks.
  - `apps/desktop/src/vault/*`: Encrypted local storage for platform cookies and user BYOK LLM keys. Credentials stay on local disk and never leave the machine unless explicitly configured.
  - `apps/desktop/src/billing/*`: Owns local license verification, subscription tier (`free` / `pro`), and idempotent quota ledger reservation/rollback.
  - `apps/desktop/src/api-server/*`: Local REST API & MCP gateway (must bind `127.0.0.1` only). Every external request MUST pass API Key auth and billing quota middleware before invoking core services.
  - `apps/license-server/*`: Lightweight cloud backend for subscription checkout webhooks, signed license issuance, and remote quota policy sync.

## 2. Standard Commands (Single Source of Truth)
- Run tests: `npm test`
- Run lint / syntax check: `npm run lint`
- Full local gate (run before claiming any task is done): `./scripts/verify.sh`

## 3. Anti-Slop, Security & Commercial Redlines
- **Laziness Protocol**: solve the target problem with minimal edits; do not refactor unrelated files.
- **No Slop Comments**: avoid "what" comments or patch explanations; keep only brief "why" comments when non-obvious.
- **No Defensive Swallowing**: never wrap logic in silent catch-all fallbacks that mask real errors.
- UI styles must consume `apps/desktop/src/renderer/design-tokens.css` variables rather than hardcoded ad-hoc colors.
- NEVER log platform cookies, session tokens, user LLM API keys, or license signing keys.
- NEVER hardcode paid-feature bypass flags or production signing secrets in `apps/`.
- External local API must bind `127.0.0.1` by default and store API keys as SHA-256 hashes (prefix + hash only).

## 4. Definition of Done (Prove It Works)
- Gate 0: keep `.ai/specs/00-prd-outline.md` and UI prototype approved before building new product/UI scopes.
- Gate 1: non-trivial features require an approved narrow `.ai/specs/<YYYY-MM-DD-slug>/spec.md` before writing production code.
- Bug fixes must reproduce failure first (Red), then prove fix (Green + `./scripts/verify.sh` exit 0).
- Before claiming completion, run `./scripts/verify.sh` and report the actual exit status and test summary.
- If a fix loop fails more than twice on the same blocker, stop and report the root cause instead of guessing.
