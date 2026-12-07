# 04 — Muse 3D Interaction Blueprint

- Status: approved for `MUSE-001..MUSE-006`
- Owner: product + renderer
- Scope: the procedural PBR 3D companion figurine, its mood engine, cross-pane staging, Motion Studio, and E2E contract.

## 0. Invariants

1. **One emotional surface, nine moods.** Every pane (Today, Workshop, Schedule, Accounts) shows the same figurine; only its stage and pose change.
2. **Pure core.** `packages/core/src/muse-3d/*` is deterministic and free of `electron`, `window`, `document`, `Date.now()`, randomness, and network I/O. The renderer feeds it `(state, elapsedMs, cursor, drag, reducedMotion)` and draws the returned `MusePoseFrame`.
3. **Tokens are the only palette.** Every surface, material, particle, and pedestal color resolves from `apps/desktop/src/renderer/design-tokens.css`. No raw hex/rgb in renderer code, and **no orange** anywhere (Craft Floor).
4. **Draft-First is untouched.** Muse reacts to work; it never pushes, publishes, or mutates a draft by itself.
5. **Calm by default.** Reduced motion removes oscillation, particles, and orbit spin while preserving posture and gaze weight.

Priority order (highest wins):

```text
alert > celebrating > active work (thinking / writing / syncing)
      > listening / curious > idle > sleeping
```

## 1. Mood State Machine

| Mood | Meaning | Entered by | Transient |
| :--- | :--- | :--- | :--- |
| `idle` | Resting, breathing, softly orbiting | default, expiry, abort | no |
| `curious` | Poke burst, head cocked toward pointer | `poke` | 1.2 s |
| `listening` | Attentive, eyes focused, ear shells forward | `listen-start` | no |
| `thinking` | Waiting on Pi Agent, hand near chin | `agent-prompt`, `tool-call` | no |
| `writing` | Tokens streaming or editor keystrokes | `agent-stream`, `editor-typing` | no |
| `syncing` | MCP/account sync, faster ring spin | `sync-start` | no |
| `celebrating` | Export/diff/agent success, arms up | `agent-complete`, `sync-complete`, `diff-applied`, `editor-export`, `pet` | 1.5 – 2.4 s |
| `alert` | Loud error, rose ring, frozen spin | `alert` | 6 s |
| `sleeping` | 60 s idle, eyes nearly closed | inactivity timeout | no |

Explicit lifecycle events (`agent-prompt`, `agent-abort`, `alert`, `alert-dismiss`, `listen-end`) force through lower-priority moods. Incidental events only win when their target priority is at least the current priority, so an alert cannot be interrupted by a poke and a celebration cannot be demoted by a keystroke. When an alert expires it hands control back to interrupted active work; otherwise transients settle to `idle`, and `idle`/`curious` fall asleep after `MUSE_INACTIVITY_TIMEOUT_MS = 60_000`.

```mermaid
stateDiagram-v2
    [*] --> idle

    idle --> curious: poke
    idle --> listening: listen-start
    idle --> thinking: agent-prompt
    idle --> writing: editor-typing
    idle --> syncing: sync-start
    idle --> celebrating: pet
    idle --> sleeping: inactivity 60s

    curious --> idle: poke burst expired
    curious --> listening: listen-start
    curious --> thinking: agent-prompt
    curious --> writing: editor-typing
    curious --> celebrating: pet

    listening --> idle: listen-end
    listening --> thinking: agent-prompt
    listening --> writing: editor-typing
    listening --> curious: poke

    thinking --> writing: agent-stream
    thinking --> celebrating: agent-complete
    thinking --> idle: agent-abort
    thinking --> alert: alert

    writing --> thinking: tool-call
    writing --> celebrating: diff-applied
    writing --> idle: agent-abort
    writing --> alert: alert

    syncing --> celebrating: sync-complete
    syncing --> idle: agent-abort
    syncing --> alert: alert

    celebrating --> idle: transient expired
    celebrating --> thinking: agent-prompt
    celebrating --> alert: alert

    alert --> idle: alert-dismiss
    alert --> thinking: agent-prompt resumed

    sleeping --> curious: poke
    sleeping --> listening: listen-start
    sleeping --> thinking: agent-prompt
    sleeping --> writing: editor-typing

    note right of alert
      Priority 5 — always wins.
      Rose ring, frozen spin,
      6 s transient.
    end note
    note right of celebrating
      Priority 4 — beats work,
      loses to alert.
    end note
    note right of sleeping
      Priority 0 — only passive
      moods sleep after 60 s.
    end note
```

The live SVG Interaction State Graph in `MUSE-005` renders `MUSE_STATE_GRAPH` directly: every node is a mood, every arrow a `MuseTransitionEdge`, and the current mood plus last transition are highlighted.

## 2. Cross-Pane Spatial Morphing & Radial Action Ring

The figurine is one continuous object that springs between four stages. It never unmounts on navigation; only the target transform, camera distance, and dock state change.

```mermaid
flowchart LR
    subgraph Panes
        Today["Today — Hero Atelier\n(large 3D stage, full orbit)"]
        Workshop["Workshop — Co-Pilot Dock\n(docked right, gaze follows editor)"]
        Schedule["Schedule — Corner Companion\n(small corner, week-view aware)"]
        Accounts["Accounts — Corner Companion\n(sync/alert aware)"]
        Studio["Motion Studio — 360° Expanded\n(full camera, finish + orbit controls)"]
    end

    Today -->|"open workshop"| Workshop
    Workshop -->|"leave editor"| Today
    Today -->|"open schedule"| Schedule
    Today -->|"open accounts"| Accounts
    Schedule -->|"summon studio"| Studio
    Accounts -->|"summon studio"| Studio
    Workshop -->|"summon studio"| Studio
    Studio -->|"minimize"| Today
    Studio -->|"dock"| Workshop

    Ring["Radial Action Ring\n(contextual, appears on hover / long-press)"]
    Ring -->|"switch mood preview"| Moods["idle / curious / thinking / celebrating / alert"]
    Ring -->|"jump to Motion Studio"| Studio
    Ring -->|"pet / poke"| React["celebrating / curious"]
    Ring -->|"dock / minimize"| Docked["Workshop dock or Today corner"]
```

Radial action ring behavior:

| Action | Gesture | Result |
| :--- | :--- | :--- |
| Switch mood preview | Hover/long-press ring, pick a mood | Preview pose for 4 s, then return to live mood; never mutates app state |
| Jump to Motion Studio | Click the studio glyph | Spring-morph to expanded 360° stage (`MUSE-005`) |
| Pet / poke | Click body (pet) or head (poke) | `pet` → `celebrating`; `poke` → `curious` burst |
| Dock / minimize | Click dock glyph | `hero` ↔ `dock` ↔ `corner`, spring-interpolated |

Morphing is a critically damped spring on position, scale, and rotation. The docked/corner stages share the same figurine memory, so a blink or celebration started in Today finishes in Workshop.

## 3. Animation Choreography & Spring Physics

All values are consumed by `MUSE_STATE_SPRINGS` and `MUSE_STATE_MOTION`; `solveMusePose` is the single deterministic frame solver. Spring integration is semi-implicit Euler with `dt` clamped to 0.1 s.

| Mood | Spring k / c / m | Head & body pose | Eyes / blink | Chest core | Arm gesture | Pedestal ring | Particle FX | Trigger | Transient |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `idle` | 120 / 18 / 1.0 | Gentle sway, soft bob, 0.5 breathe | 0.82 open, 4.2 s blink | 0.35 glow, low pulse | Relaxed near torso | 1.00 scale, slow 0.25 spin | Sparse 0.18 drift | default | — |
| `curious` | 160 / 16 / 1.0 | Head cocked +0.12 yaw / 0.06 roll | 0.95 open, 3.2 s blink | 0.45 glow, 0.30 pulse | One hand raised | 1.04 scale, 0.50 spin | 0.35 drift rising | `poke` | 1.2 s |
| `listening` | 140 / 20 / 1.0 | Leaning in, −0.04 roll | 0.75 open, focused 0.80 | 0.50 glow, 0.25 pulse | Ear shells forward | 1.02 scale, 0.35 spin | 0.25 drift | `listen-start` | — |
| `thinking` | 90 / 14 / 1.0 | Chin down −0.12 pitch, +0.10 roll | 0.55 open, 6 s blink | 0.60 glow, 0.45 pulse | Hand near chin | 1.00 scale, 0.70 spin | 0.30 orbit | `agent-prompt`, `tool-call` | — |
| `writing` | 110 / 16 / 1.0 | Head down 0.14 pitch, −0.16 yaw | 0.60 open, focused 0.95 | 0.55 glow, 0.50 pulse | Typing rhythm | 1.00 scale, 0.85 spin | 0.32 drift | `agent-stream`, `editor-typing` | — |
| `syncing` | 100 / 15 / 1.0 | Upright, subtle pulse | 0.70 open, 4.6 s blink | 0.70 glow, 0.60 pulse | Both hands open | 1.06 scale, 1.20 spin | 0.45 drift | `sync-start` | — |
| `celebrating` | 220 / 12 / 0.9 | Big bob, +0.12 sway | 1.00 open, smile 1.0 | 0.95 glow, 0.85 pulse | Both arms up, wave 0.9 | 1.12 scale, 1.60 spin | 0.85 burst | `agent-complete`, `sync-complete`, `diff-applied`, `editor-export` | 1.5 – 2.4 s |
| `alert` | 320 / 10 / 0.8 | Startled −0.18 pitch, fast sway | 1.00 open, smile 0 | 0.80 rose glow, 0.90 pulse | Arms up defensively | 1.08 scale, 0.20 frozen spin | 0.70 jitter | `alert` | 6.0 s |
| `sleeping` | 60 / 22 / 1.2 | Head dropped +0.20 pitch, +0.12 roll | 0.05 open, 8 s slow blink | 0.15 glow, 0.08 pulse | Arms down | 0.96 scale, 0.08 spin | 0.08 drift | inactivity 60 s | — |

Additional solver rules:

- **Gaze**: cursor is clamped to `[-1, 1]` and rotated by `-orbitAngle`, then contributes to head yaw/pitch. `reducedMotion` keeps only 12% of gaze weight.
- **Orbit**: drag adds radians and velocity; release springs back to 0 via `MUSE_ORBIT_SPRING` unless `orbitLocked`; reduced motion snaps to 0. Angles wrap into `(-π, π]`.
- **Blink**: deterministic sawtooth window per mood; openness = base × (1 − 0.92 × blink).
- **Particles**: phase advances by `elapsedMs × drift`; opacity breathes; both freeze under reduced motion.
- **Pedestal**: ring scale and glow oscillate around the mood base; spin is `elapsed × ringSpin + orbitAngle`, frozen to `orbitAngle` under reduced motion.

## 4. Material & Lighting Palette

`MUSE-002` extends `apps/desktop/src/renderer/design-tokens.css` with `--muse-*` aliases. Every alias derives from an existing token or a tokenized surface, and the Three.js materials read these custom properties at runtime — no literal colors in renderer code.

| Finish | Surface / material | Token mapping (source → `--muse-*`) | Look |
| :--- | :--- | :--- | :--- |
| `porcelain` | Sculpted matte shell, PBR roughness ~0.62, clearcoat ~0.15 | `--surface-card` + `--graphite-50` → `--muse-porcelain`; blush `--status-danger` → `--muse-blush` | Soft Porcelain Ivory, warm translucent clay |
| `liquid-glass` | Transmission ~0.72, thin-film iridescence, roughness ~0.18 | `--brand-blue` + `--surface-pill` → `--muse-glass-cyan`; rim `--brand-blue-strong` | Liquid Glass Cyan, Apple-blue refractions |
| `graphite` | Anodized metal, roughness ~0.38, metalness ~0.85 | `--graphite-900` + `--graphite-700` → `--muse-graphite`; edge `--graphite-300` | Matte Graphite, precise and quiet |

Shared accents:

| Role | Token |
| :--- | :--- |
| Energy core, gaze, primary ring | `--brand-blue` / `--brand-blue-strong` |
| Celebration, synced pedestal | `--status-green` → `--muse-mint` |
| Blush, alert ring, warning particle | `--status-danger` → `--muse-rose` |
| Pedestal body / shadow | `--surface-subtle` → `--muse-pedestal` |
| Text, graphite finish base | `--graphite-900` / `--graphite-700` |

**Banned:** orange (`--muse-*` must never alias an orange hue). UI accents stay Apple Blue.

Lighting rig (`RoomEnvironment` + procedural softboxes):

- **Key**: large softbox front-left, warm-neutral, intensity ~2.2.
- **Fill**: broad cool fill front-right, intensity ~0.7.
- **Rim**: narrow back light picking out ear shells and pedestal, intensity ~1.4.
- **Environment**: `RoomEnvironment` PMREM for soft reflections; ACES filmic tone mapping; exposure ~1.0.
- **Core**: emissive chest sphere + point light tinted `--brand-blue`; alert shifts it to `--status-danger`; celebration to `--status-green`.
- **Pedestal ring**: emissive torus that brightens with `ringGlow` and scales with `ringScale`.

The Canvas2D fallback (no WebGL) draws the same palette: porcelain silhouette, blue core, mood-tinted ring, two blinking eyes — no Three.js required.

## 5. Implementation Map

| Area | Files |
| :--- | :--- |
| Pure engine | `packages/core/src/muse-3d/{types,state-machine,kinematics,index}.ts` |
| Engine tests | `tests/muse-3d-engine.test.ts` |
| Autonomous workflow | `scripts/muse-3d-{helpers,loop}.py`, `.ai/prompts/muse-{worker,reviewer}.md`, `tests/muse-3d-loop.test.ts` |
| Renderer scene (`MUSE-002`) | `apps/desktop/src/renderer-react/muse/*`, `design-tokens.css` `--muse-*` block |
| State bridge (`MUSE-003`) | `apps/desktop/src/renderer-react/stores/muse-store.ts` |
| Cross-pane stage (`MUSE-004`) | Today/Workshop/Schedule/Accounts panes + stage component |
| Motion Studio (`MUSE-005`) | SVG state graph, choreography deck, finish switcher |
| E2E (`MUSE-006`) | `scripts/smoke-muse-3d-flow.mjs`, `scripts/capture-muse-3d.mjs` |

Verification for every Muse stage: unit tests for the pure engine, real Electron Playwright pixels for the renderer, `oxlint` + `knip` + `tsc` + build + secret/NUL scan, and `./scripts/verify.sh` exit `0`. Source files stay `<= 400` lines, test files `<= 500` lines.
