# Technical Baseline: MediaDesk v1.0 Architecture & Persistence

- Date: 2026-12-06
- Status: approved (Gate 0 technical anchor)

## 1. Local Persistence (Zero Native Build Friction)
- Avoid native C++ addons (like `better-sqlite3`) in v1.0 to eliminate Electron/Node ABI rebuild failures across macOS/CI.
- Use **atomic encrypted/structured local files** under Electron `app.getPath("userData")` (or configurable `MEDIADESK_DATA_DIR` for tests):
  - `vault.enc.json` (AES-256-GCM): platform cookies, BYOK LLM keys, API key hashes.
  - `snapshots.json`: platform metrics snapshots (already implemented in `SnapshotStore`).
  - `drafts.json` & `schedule.json`: source drafts, undo snapshots, and scheduled queue.
  - `STYLE.md`: plain Markdown voice & anti-slop rules editable in UI and injected into rewrite prompts.

## 2. In-Process Subagent Coordinator & Worker Runtime
- Implement an in-process `SubagentCoordinator` (`apps/desktop/src/core/subagent-coordinator.ts`) running isolated async worker tasks via `AbortController` + per-task state machine (`queued | running | completed | failed | cancelled`):
  - Workers emit progress events over Electron IPC (`subagents:updated`) so the left-pane strip updates in real time.
  - LLM-backed workers reuse the user's BYOK client (`BriefingEngine` / `LlmClient`); deterministic workers (`Syncer`, `Guardrail`, `CardRenderer`) run locally without burning LLM tokens.

## 3. Offscreen PNG Card Renderer & Browser Session Isolation
- Each platform uses a dedicated Electron session partition `persist:mediadesk-<platform>` (already defined in `BasePlatformAdapter`), keeping cookies isolated per platform.
- Xiaohongshu 3:4 PNG cards (1242×1660) render via an offscreen Electron `BrowserWindow` (`show: false`, `contextIsolation: true`) loading pure local HTML/CSS from `design-tokens.css` and `capturePage()`.
