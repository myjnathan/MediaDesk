# Design: F23 occlusion and effective visibility guards

## Mutation harness

- `assertMutationRejected(avatar,label,apply,undo)` applies CSSOM mutation, expects `assertAvatarGeometry` to reject, always undoes, then rechecks healthy geometry.
- Ready-narrow mutations: `node.style.opacity="0"` on avatar drawer; subtitle `color/-webkit-text-fill-color` CSS Color 4 transparent via `color-mix(in srgb, red 0%, transparent)`; fixed full-viewport `z-index:2147483647` 0.2-alpha overlay with `pointer-events:none`; close button `pointer-events:none`; drawer `clip-path:circle(0px)`. A negative control sets `.grow` color transparent while account name/subtitle remain opaque and expects geometry to pass.
- `page.addStyleTag` was rejected by page CSP `style-src 'self'`; element CSSOM property mutation is permitted and does not weaken CSP.
- Red baseline: with only previous geometry assertions, first mutation (`ancestor opacity`) produced `Missing expected rejection`; after enhancement all mutations reject and restore.

## Effective visibility checks

- `effectiveOpacity(element)` walks element→ancestors multiplying computed opacity; must exceed 0.01.
- `colorAlpha` parses transparent/hex/rgb-comma 4th/any functional CSS `/ alpha` including percentage/none; text alpha >0.01 is asserted only for title, account name, subtitle and close, so containers without direct text do not falsely fail.
- `hitTest(element)` temporarily forces unrelated, actually painted `pointer-events:none` nodes to auto for the 20/50/80% × 25/50/75% sample and restores inline values in `finally`; hit must be the element or a descendant (ancestor hits no longer accepted), catching non-hit-testable overlays, unclickable buttons and clipped drawers. `paints` requires nonzero box, display/visibility/effective opacity and a background/image/shadow/filter, direct text, border or replaced-element paint. A fixed `pointer-events:none; opacity:0` helper is accepted as a negative control, so invisible layers are not turned into false occluders.
- Checks accumulate per measured element (`body`, `grow`, account name, subtitle, head, title, close); any violation throws with label and JSON layout.

## Scope

- Only smoke test code/documentation changed; production CSS/UI untouched.
- Five sample points detect full/near-full overlays; arbitrary small occlusion rectangles, shadow DOM and OS-level occlusion remain outside this guard. Alpha parsing covers computed CSS representations used by Chromium but not every future syntax.
