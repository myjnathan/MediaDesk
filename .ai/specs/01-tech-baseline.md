# Technical Baseline: MediaDesk Core-First Multi-Surface & MCP Architecture

- Date: 2026-12-06
- Status: approved (Gate 0 technical anchor)

## 1. Core-First Monorepo Layout (`packages/*` + `apps/*`)
To cleanly support **macOS, Windows, iPhone, and DSH Plugin** without duplicating business logic:

- `packages/core` (**Zero Electron / OS-specific UI dependencies**):
  - `adapters/`: Platform contracts & 8 platform parsers, accepting injected `Transport` / `BrowserSessionProvider`. Never imports `billing` or `electron`.
  - `storage/`: Platform-agnostic `StorageDriver` interface + atomic encrypted/JSON Node driver (Windows & macOS path-safe, zero native C++ addons) + in-memory driver (for iOS/tests).
  - `vault/`: AES-256-GCM credential vault (`LocalCredentialVault`) using Node `crypto` / injectable driver.
  - `briefing/`: BYOK `BriefingEngine` + `STYLE.md` voice loader.
  - `studio/`: Draft models, undo stack, Draft-First push-to-drafts flow, Markdown -> WeChat HTML / Xiaohongshu card spec, and Guardrail pre-flight checker.
  - `subagents/`: In-process `SubagentCoordinator` with `AbortController`, state events, and worker registry.
  - `mcp-client/`: **External MCP Client Hub** supporting `stdio` (e.g. local Notion/Obsidian/filesystem MCP servers) and `http` JSON-RPC 2.0 MCP servers (e.g. Notion / Google Docs remote MCP), with presets, tool discovery (`tools/list`), tool execution (`tools/call`), and document import/export adapters (`McpContentSource`).
  - `facade/`: Unified `MediaDeskRuntime` entry point used identically by Electron, HTTP/MCP Daemon, and DSH Plugin.
- `packages/server`: Headless HTTP + REST API + MCP Server (`POST /mcp`) + Pairing/Auth middleware so **iPhone app**, CLI, and external automations can connect safely (default `127.0.0.1`, optional paired LAN mode).
- `packages/dsh-plugin`: **DeepSeek Harness (DSH) Plugin Adapter** exposing MediaDesk tools (`sync_platforms`, `import_from_mcp`, `generate_briefing`, `push_to_drafts`) via DSH plugin manifest & tool handlers.
- `apps/desktop`: Cross-platform **macOS + Windows Electron** app wrapping `packages/core` + `packages/server` with `BrowserWindow` QR login & offscreen PNG card rendering.
- `apps/mobile-ios`: iPhone client API SDK & protocol contract connecting to `packages/server` (view briefings, inspect/trigger subagents, approve draft pushes).
- `apps/license-server`: Optional cloud subscription & managed quota backend.

## 2. External MCP Integration Security & Portability
- MCP server configs (`mcp-servers.json`) store server definitions separately from secrets; tokens/OAuth secrets stay in `LocalCredentialVault` and are injected via headers/env only at call time (never logged or returned in API previews).
- All file paths use `path.join` / `os.homedir()` / `process.env.APPDATA` / `MEDIADESK_DATA_DIR` for full macOS + Windows compatibility.
