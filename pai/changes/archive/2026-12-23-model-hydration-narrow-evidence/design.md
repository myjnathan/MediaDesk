# Design: F23 narrow-window hydration evidence

## Deterministic E2E barrier

- `handlers-llm.ts` adds an E2E-only gate-file barrier: when `MEDIADESK_E2E=1` and `MEDIADESK_E2E_LLM_GET_CONFIG_GATE` is set, `llm:get-config` checks `existsSync(gate)` every 20ms until removed or an 8s safety deadline. Existing delay env remains for old tests. Gate is read only under E2E flag; script creates it before launch, removes it to release loading → ready, recreates before reload, and removes in `finally`.
- After launch, resize via existing `resizeWindow` to 360×640 (app minimum width 320). Immediately open avatar drawer in loading state, assert exact copy and that model button still reads `正在读取模型…`, check geometry, save `model-hydration-loading-narrow.png`.
- Existing settings/API loading assertions run after closing avatar; gate removed, wait for unconfigured `演示模式`, configure `ux-fixture`; recreate gate, reload, assert exact loading label while held, remove gate, wait ready.
- Ready avatar drawer at 360×640 after release asserts exact `ux-fixture` and configured subtitle, geometry and saves `model-hydration-ready-narrow.png`; then resize 1280×840, recheck geometry and final screenshot `model-hydration-end.png`.

## Geometry assertions

`assertAvatarGeometry` evaluates:
- Computed `display != none`, `visibility != hidden`, opacity >0.01, `getClientRects().length>0` and positive box for every measured element, catching hidden subtitles.
- `.md-dialog.side` rect within viewport (1px rounding); `.md-dialog-head h2`, `.list-row small`, `.list-row .grow`, `.md-dialog-body`, `.md-dialog-head`, account name and close button inside appropriate parent/drawer; `scrollWidth <= clientWidth+1` for all; `scrollHeight <= clientHeight+1` for non-body elements while body remains intentionally scrollable.
- Rect intersection area ≤1px² for title vs close, account name vs subtitle, subtitle vs close, catching transforms/negative margins that overlap.
- Account name, subtitle and identity block inside `body`'s visible rect (top/bottom/left/right), catching elements pushed outside the scroll viewport; existing `assertNoOverflow` checks document/body vs innerWidth.
- Loading/ready subtitles and ready model label use exact trimmed equality instead of substring assertions.

## Verification and boundaries

- E2E exit 0 with screenshot files; visually inspect PNGs (loading/ready narrow and wide). Isolated temp directories retain screenshots as evidence.
- No product CSS/state code changed: existing wrapping/`overflow-wrap:anywhere`/95vw side drawer passed geometry at 360×640 and 1280×840.
- Only local config status copy is verified. Real model connection/quality and real accounts remain unverified.
