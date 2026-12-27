# M2 · Desktop workspace and H2 validation

English | [中文](m2-workspace.zh.md)

On 2026-12-26 Nathan approved M2 and the M3 specification. Codex owns the local macOS arm64 candidate on a single fork without parallel development. See W2–W4 (`mediadesk-dsh-desktop-plan-20261225.md`), M1 (`m1-baseline-validation-20261225.md`) and the design baseline creatorhub-desktop@c6f69c0, under docs/prd/workspace-states.md, docs/prd/journeys.md and docs/assets/readme-main-workspace.png.

## Readiness review

- G0 A creator needs to change views and resume typing in the same conversation. The offline prototype leaves DSH compatibility untested. Adoption and repeat delegation need later validation.
- G1 Nathan authorized the step pending at M1. W2 covers identity, menus, welcome and data separation. W3 covers navigation and theme. W4 retains the Session and view state. No creation, storage, publishing, real model calls or account actions. Views must identify unavailable services and avoid fabricated counts and receipts.
- G2 The layout plugin owns root. Both sidebars already have owners. H2 wraps the same AppFrame, panels, tools, settings and Host inside the layout plugin. Stop if this requires a new Session engine, a second input or a permission bypass. Only the unsigned mac-arm64 build with MEDIADESK_LOCAL=1 selects the separate output, Host under userData, no dsh registration and no official updates. Omit the flag to rebuild the original app or restore M1 code without deleting user data.
- G3 The only local worktree on mediadesk/desktop-client was clean at M1 and pai-state-check returned STATE_OK. The shared check returned BLOCKED for lack of --shared/--tip. Only the official origin exists, master has advanced and the local branch has no remote counterpart. The local experiment involves no shared handoff or merge. The upstream dsh-v0.4.0-alpha.1 tag matched the approved revision via git ls-remote. The design tree was clean. The locked Node 24.22.3 cache and headers, pnpm 11.28.5, M1 build and disk space were verified. Independent acceptance remains separate.

## Journey and breakpoints
```mermaid
flowchart LR
  A[独立启动] --> B[欢迎]
  B -->|稍后配置| C[Muse 与空白创作区]
  B -->|缺少密钥| B
  C --> D[输入但不发送]
  D --> E[资料] --> F[作品] --> G[任务] --> C
  C --> H[设置或会话侧栏] --> C
  C --> I[完全退出] --> A
```

|Case|Layer and input|Expected result and recovery|
|---|---|---|
|M2-01|L1 Node with inherited official ID or release environment|Separate preview, no official update or protocol, unchanged upstream build, reject unsupported targets.|
|M2-02|L2 headless component journey across all four views|One selected destination, same input and draft, expandable layout, no false completion.|
|M2-03|L3 packaged app with blank credentials, skip, navigation, settings and restart|MediaDesk identity, recoverable setup, real Session, no fake success without a model, reusable profile. No guarantee of unsent drafts across process restarts.|
|M2-04|1440×900, 1280×800, 1024, narrow, light and dark|Persistent Muse, stage and copy panel. Reflow without blocking controls on long input. Populated artifacts await M3.|
|M2-05|Regression|Retain DSH layout. Record build, GUI and Web replay results, omissions and failures. Independent review remains pending.|
