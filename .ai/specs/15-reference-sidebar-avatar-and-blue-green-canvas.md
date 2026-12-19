# Spec 15: Reference Left Sidebar, Floating Circular Mascot Avatar, and Pale Blue → Green Ambient Canvas

## Goal

Match the user's reference screenshot (`media_1797653644002_a1d8d2e9.jpg`) for the left sidebar layout and animated mascot presentation, and shift the entire desktop shell canvas to a very-light **blue → green** ambient gradient.

## Strict Constraints & Craft Floor

- **Zero raw colors** (`#...`, `rgb()`, `rgba()`, `hsl()`, `hsla()`) anywhere under `apps/desktop/src/renderer-react/`. ALL colors MUST be defined as CSS custom properties in `apps/desktop/src/renderer/design-tokens.css`.
- **Preserve exact token values** asserted by E2E:
  - `--graphite-900: #1d1d1f;`
  - `--brand-blue: #0095ff;`
  - `--primary-ink: #3c3b41;`
- **Zero JSX `style={{}}`** attributes.
- **File size**: every `.ts`/`.tsx`/`.mjs` source file `<= 400` LOC (tests `<= 500` LOC). Note `ChatPanel.tsx` is currently `398` LOC — extract the pill composer / playbook drawer into `apps/desktop/src/renderer-react/components/workshop/ChatComposerPill.tsx` and the avatar nameplate/popover into `apps/desktop/src/renderer-react/muse/MuseAvatarBadge.tsx` so every file stays well under 350 LOC.
- **Zero nested `.liquid-surface`** or nested `.bento-card`.
- Keep all existing E2E IDs/attributes working (`[data-muse-companion]`, `[data-muse-stage]`, `canvas[data-muse-canvas]`, `[data-muse-skin]`, `[data-muse-slot-id="companion"]`, `#btn-pet-collapse`, `#btn-pet-expand`, `#pet-collapsed-pill`, `#chat-log`, `#chat-input`, `#btn-chat-send`, `#chat-diff`, `#btn-apply-diff`, `#btn-discard-diff`, `#sidebar-resize-handle`, `#sidebar-float-handle`, `#btn-sidebar-widen`, `#btn-sidebar-side`, `#btn-sidebar-float`, `#btn-chat-reset`, `#btn-chat-stop`).

## 1. Very-Light Blue → Green Ambient Canvas (`apps/desktop/src/renderer/design-tokens.css`)

Update `:root` tokens:
- `--surface-canvas: #eef5f4;`
- `--bg-ambient-sky: linear-gradient(135deg, #e1effb 0%, #e7f4f8 36%, #ebf7f2 68%, #e4f5ea 100%);`
- Add semantic tokens for the reference sidebar and floating controls:
  - `--bg-sidebar-surface: rgba(242, 247, 249, 0.72);`
  - `--bg-sidebar-fade-top: linear-gradient(180deg, rgba(235, 244, 248, 0.94) 0%, rgba(235, 244, 248, 0.6) 56%, rgba(235, 244, 248, 0) 100%);`
  - `--glass-circle-bg: rgba(255, 255, 255, 0.82);`
  - `--glass-circle-border: rgba(255, 255, 255, 0.94);`
  - `--glass-circle-shadow: 0 2px 10px rgba(34, 52, 62, 0.08), 0 0 0 0.5px rgba(34, 52, 62, 0.05);`
  - `--pet-avatar-ring: rgba(255, 255, 255, 0.96);`
  - `--pet-avatar-shadow: 0 8px 22px rgba(28, 48, 60, 0.12), 0 2px 6px rgba(28, 48, 60, 0.06);`
  - `--floating-pet-size: 64px;`
  - `--chat-card-bg: rgba(255, 255, 255, 0.92);`
  - `--chat-card-shadow: 0 2px 12px rgba(32, 50, 62, 0.05), 0 0 0 0.5px rgba(32, 50, 62, 0.04);`
  - `--composer-pill-bg: rgba(255, 255, 255, 0.94);`
  - `--composer-pill-shadow: 0 6px 24px rgba(32, 50, 62, 0.08), 0 1px 4px rgba(32, 50, 62, 0.05), 0 0 0 0.5px rgba(32, 50, 62, 0.05);`

Do NOT modify `--graphite-900`, `--brand-blue`, `--primary-ink`, or `.studio-theme-*` blocks.

## 2. Floating Circular Animated Mascot Avatar (`CompanionSidebar.tsx`, `MuseAvatarBadge.tsx`, `MuseCompanionStage.tsx`, `muse.css`)

1. Remove the tall 194px stacked top pet panel and horizontal `#pet-chat-resize-handle` from the visual flow so the chat stream reclaims ~150px of vertical height.
2. In `CompanionSidebar.tsx`, render `.companion-floating-head` pinned at the top of `.companion-sidebar` (`position: absolute; top: 0; left: 0; right: 0; z-index: 12; pointer-events: none; padding: 10px 10px 28px; background: var(--bg-sidebar-fade-top);`):
   - Left zone: compact circular glass buttons `#btn-sidebar-widen` and `#btn-sidebar-float` (`28×28px` circles, `gap: 4px`, `pointer-events: auto`).
   - Center zone: `<MuseAvatarBadge />` (when `!petCollapsed`) or `#pet-collapsed-pill` (when `petCollapsed`):
     - Inside `MuseAvatarBadge.tsx`:
       - Circular slot anchor: `<div className="muse-slot muse-slot--companion" data-muse-slot data-muse-slot-id="companion" aria-hidden="true" />` styled as `width: var(--floating-pet-size); height: var(--floating-pet-size); border-radius: 50%; border: 2px solid var(--pet-avatar-ring); box-shadow: var(--pet-avatar-shadow); background: var(--muse-porcelain); overflow: hidden; pointer-events: none;`.
       - Tiny rounded white pill nameplate directly overlapping the bottom edge (`margin-top: -11px; z-index: 36; position: relative; pointer-events: auto;`): button `#btn-muse-nameplate` showing the active pet label (`Muse`) with `height: 22px; padding: 0 10px; border-radius: 9999px; background: var(--glass-circle-bg); box-shadow: var(--glass-circle-shadow); font-size: 11.5px; font-weight: 600; color: var(--text-primary);`.
       - Clicking `#btn-muse-nameplate` toggles an accessible glass popover (`.muse-avatar-popover`) anchored cleanly below the pill containing:
         - `<MusePetBar mood={mood} skin={skin} onSkin={setSkin} />` (preserving `data-muse-pet-status` and `data-muse-skin-option="red-panda" | "sea-otter" | "ragdoll-kitten"`).
         - Collapse button `#btn-pet-collapse` ("收起陪伴").
       - Keep `.muse-avatar-popover` closed by default so the floating avatar stays clean and matches the reference screenshot.
       - Close popover on `Escape` or outside click.
   - Right zone: compact circular glass buttons `#btn-chat-reset`, `#btn-chat-stop`, and `#btn-sidebar-side` (`28×28px` circles, `gap: 4px`, `pointer-events: auto`).
   - At `320px` sidebar width: centered avatar occupies ~`x=128..192` (`64px`). Left 2 buttons occupy `~60px`. Right 3 buttons occupy `~92px`. Zero overlap!
3. In `MuseCompanionStage.tsx`:
   - Keep tracking `[data-muse-slot-id="companion"]` via `getBoundingClientRect()` (ZERO remount across tabs!).
   - When `mode === "hero"` and `!stageCollapsed`: add class `muse-companion--avatar` so `.muse-companion` and `.muse-stage` become **perfect circles** (`border-radius: 50%`, `border: 2px solid var(--pet-avatar-ring)`, `box-shadow: var(--pet-avatar-shadow)`, `overflow: hidden`).
   - In `muse.css`, when `.muse-companion--avatar` is active:
     - Hide `.muse-pet-bar`, `.muse-ring-toggle`, and `.muse-radial-ring` inside the tiny 64×64 circle so the animated fluffy character fills the circular badge cleanly with no visual clutter.
     - Render `MusePetBar` inside `MuseAvatarBadge`'s popover instead (or keep it hidden in avatar mode). Note `tests/muse-stage.test.ts` checks `MusePetBar.tsx` contains `data-muse-pet-status` and `data-muse-skin-option`, and `MuseCompanionStage.tsx` contains `data-muse-stage-mode`, `data-muse-live-mood`, `data-muse-skin={skin}`, and `[data-muse-slot-id="companion"]` — ALL remain satisfied!
     - Keep `MusePetBar` rendered only inside `MuseAvatarBadge` popover when open (or if `mode === "corner"`, show clean minimal circle or compact card as before).

## 3. Clean Full-Height Chat Stream & Rounded White Message Cards (`ChatPanel.tsx`, `companion-sidebar.css`)

- Remove the legacy `.chat-header` bar row inside `ChatPanel.tsx` since the floating overlay header now holds the avatar and toolbar circles! Keep a visually-hidden (`sr-only`) `.chat-header-title` with `<h3>Pi 助手</h3>` (`height <= 28px`) only if needed for `smoke-pi-agent-flow.mjs` (check line 157: `if (!title || titleHeight > 28)`).
- Move the sidebar toolbar buttons (`#btn-sidebar-widen`, `#btn-sidebar-float`, `#btn-chat-reset`, `#btn-chat-stop`, `#btn-sidebar-side`) into the floating overlay header inside `CompanionSidebar.tsx` (or a small `CompanionFloatingHead.tsx`).
- `.companion-sidebar .chat-log`:
  - `padding: 96px 12px 16px;` so the first message starts cleanly below the floating avatar and scrolled messages pass softly beneath the top fade gradient.
  - `gap: 10px;`
- `.companion-sidebar .chat-message.assistant`:
  - `border: 0; border-radius: 18px; padding: 12px 14px; background: var(--chat-card-bg); box-shadow: var(--chat-card-shadow); color: var(--text-primary);`
- `.companion-sidebar .chat-message.user`:
  - `border: 0; border-radius: 18px; padding: 10px 14px; background: var(--primary-ink); color: var(--primary-ink-fg);`
- Add a floating circular scroll-to-bottom button (`#btn-chat-scroll-bottom`, `32×32px` circle, `background: var(--glass-circle-bg); box-shadow: var(--glass-circle-shadow)`) centered above the composer whenever the user scrolls up more than 120px from the bottom.

## 4. Floating Bottom Pill Composer (`ChatComposerPill.tsx`, `companion-sidebar.css`)

Extract `ChatComposerPill.tsx` from `ChatPanel.tsx`:
- Form `#chat-form.chat-form.chat-composer-pill`:
  - Single horizontal row (`display: flex; flex-direction: row; align-items: flex-end; gap: 6px; padding: 6px 8px; margin: 2px 10px 10px; border: 0; border-radius: 28px; background: var(--composer-pill-bg); box-shadow: var(--composer-pill-shadow);`).
- Left: circular `+` button (`#btn-chat-playbooks-toggle`, `30×30px` circle, `background: var(--glass-muted-section)`) toggling a compact floating playbook chips popover (`.chat-playbooks-popover`) right above the pill composer containing all `.chat-quick-prompt` buttons for the active tab.
- Center: `<textarea id="chat-input" className="text-area chat-input" rows={1} placeholder="和 Pi 助手聊聊，或输入 /cli status…" />` (`min-height: 28px; max-height: 112px; padding: 4px 2px; border: 0; background: transparent; flex: 1;`).
- Right: solid circular `↑` send button (`#btn-chat-send`, `30×30px` circle, `background: var(--primary-ink); color: var(--primary-ink-fg);`).
- Keep `.chat-quick-prompt` styled in `companion-sidebar.css` so `tests/muse-stage.test.ts` stays green.

## 5. Tests & Verification

1. Update `scripts/smoke-muse-stage-flow.mjs`:
   - Before clicking `[data-muse-skin-option="${skin}"]`, open the nameplate popover (`if (!(await page.isVisible(`[data-muse-skin-option="${skin}"]`))) await page.click("#btn-muse-nameplate");`).
   - Do the same before the final `red-panda` reset click.
2. Run `bash scripts/verify.sh` — all 8 gates must pass (LOC check, oxlint, knip, tsc, unit tests, build, E2E smoke).
3. Verify zero raw color literals in `apps/desktop/src/renderer-react/` and zero JSX `style={{}}`.
4. Do NOT touch `.env.local` or `.codex/`. Do NOT commit or push until review.
