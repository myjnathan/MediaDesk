import assert from "node:assert/strict";
import test from "node:test";
import {
  FOLLOW_CARD_CAPTION_MAX_COLUMNS,
  FOLLOW_CARD_MIN_CONTRAST,
  FOLLOW_CARD_PRESETS,
  FOLLOW_CARD_QUIET_ZONE,
  buildFollowCardLayout,
  clampDisplayColumns,
  contrastRatio,
  countDarkModules,
  displayColumns,
  planFollowCard,
  type FollowCardOptions,
  type FollowCardPreset,
} from "../packages/core/src/studio/follow-card.ts";
import { renderFollowCardHtml } from "../packages/core/src/studio/follow-card-render.ts";
import type { TokenMap } from "../packages/core/src/studio/tokens.ts";

const TOKENS: TokenMap = {
  "--studio-bg": "#ffffff",
  "--studio-fg": "#1d1d1f",
  "--studio-muted": "#6e6e73",
  "--studio-accent": "#007aff",
  "--studio-rule": "#d2d2d7",
  "--studio-quote-bg": "#f5f5f7",
  "--studio-code-bg": "#f5f5f7",
  "--studio-title": "#1d1d1f",
};

const INK_TOKENS: TokenMap = {
  ...TOKENS,
  "--studio-bg": "#14161a",
  "--studio-fg": "#e6e6e6",
};

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const HEX = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;
const RGB = /\b(?:rgb|rgba|hsl|hsla)\(/i;

function base(overrides: Partial<FollowCardOptions> = {}): FollowCardOptions {
  return {
    payload: "https://example.com/@creator",
    preset: "wechat",
    theme: "apple",
    caption: "关注我，一起写作",
    ...overrides,
  };
}

function okPlan(options: FollowCardOptions, tokens: TokenMap = TOKENS) {
  const result = planFollowCard(options, tokens);
  assert.equal(result.ok, true, result.ok ? "" : `${result.code}: ${result.message}`);
  if (!result.ok) throw new Error("unreachable");
  return result.card;
}

test("planFollowCard keeps a quiet zone of at least 4 modules on every side", () => {
  for (const preset of Object.keys(FOLLOW_CARD_PRESETS) as FollowCardPreset[]) {
    const card = okPlan(base({ preset }));
    assert.ok(card.quietZone >= 4);
    assert.equal(card.quietZone, FOLLOW_CARD_QUIET_ZONE);
    // The rendered block is the matrix plus the quiet zone on both axes, and it
    // must sit fully inside the canvas with positive module pixels.
    assert.equal(card.qrRect.size, (card.qr.size + card.quietZone * 2) * card.modulePixels);
    assert.ok(card.modulePixels >= 1);
    assert.ok(card.qrRect.x >= 0);
    assert.ok(card.qrRect.y >= 0);
    assert.ok(card.qrRect.x + card.qrRect.size <= card.width);
    assert.ok(card.qrRect.y + card.qrRect.size <= card.height);
  }
});

test("planFollowCard returns the exact canvas size for every preset", () => {
  for (const preset of Object.keys(FOLLOW_CARD_PRESETS) as FollowCardPreset[]) {
    const spec = FOLLOW_CARD_PRESETS[preset];
    const card = okPlan(base({ preset }));
    assert.equal(card.width, spec.width);
    assert.equal(card.height, spec.height);
  }
});

test("planFollowCard repairs inverted fg/bg polarity", () => {
  const card = okPlan(base({ theme: "ink" }), INK_TOKENS);
  assert.equal(card.palette.repaired, true);
  assert.equal(card.palette.darkToken, "--studio-bg");
  assert.equal(card.palette.lightToken, "--studio-fg");
  assert.ok(card.palette.contrastRatio >= FOLLOW_CARD_MIN_CONTRAST);
});

test("planFollowCard rejects token pairs below 4.5:1", () => {
  const low = planFollowCard(base(), { ...TOKENS, "--studio-fg": "#777777", "--studio-bg": "#888888" });
  assert.equal(low.ok, false);
  if (!low.ok) {
    assert.equal(low.code, "FOLLOW_CARD_LOW_CONTRAST");
    assert.match(low.message, /below 4\.5:1/u);
  }
  const ratio = contrastRatio("#777777", "#888888");
  assert.ok(ratio !== null && ratio < FOLLOW_CARD_MIN_CONTRAST);
});

test("planFollowCard rejects unparseable theme colors", () => {
  const result = planFollowCard(base(), { ...TOKENS, "--studio-fg": "black" });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "FOLLOW_CARD_INVALID_OPTION");
});

test("CJK-aware clamping counts two columns per glyph", () => {
  assert.equal(displayColumns("中文"), 4);
  assert.equal(displayColumns("ab"), 2);
  const clamped = clampDisplayColumns("关".repeat(40), FOLLOW_CARD_CAPTION_MAX_COLUMNS);
  assert.equal(clamped.truncated, true);
  assert.ok(clamped.columns <= FOLLOW_CARD_CAPTION_MAX_COLUMNS);
  assert.ok(clamped.text.endsWith("…"));

  const card = okPlan(base({ caption: "关".repeat(40), handle: "@" + "字".repeat(40) }));
  assert.equal(card.caption.truncated, true);
  assert.equal(card.handle.truncated, true);
  assert.ok(displayColumns(card.caption.text) <= FOLLOW_CARD_CAPTION_MAX_COLUMNS);
});

test("logo and avatar stay outside the QR code", () => {
  const card = okPlan(base({ avatarDataUrl: PNG, logoDataUrl: PNG }));
  assert.ok(card.avatar);
  assert.ok(card.logo);
  assert.ok(card.avatar!.y + card.avatar!.size <= card.qrRect.y);
  assert.ok(card.logo!.y + card.logo!.size <= card.qrRect.y);
  assert.ok(card.logo!.x >= card.qrRect.x + card.qrRect.size);
});

test("buildFollowCardLayout validates input without throwing", () => {
  assert.equal(buildFollowCardLayout({ ...base(), payload: "   " }).ok, false);
  const empty = buildFollowCardLayout({ ...base(), payload: "" });
  if (!empty.ok) assert.equal(empty.code, "FOLLOW_CARD_EMPTY_PAYLOAD");

  const badPreset = buildFollowCardLayout({ ...base(), preset: "wide" as never });
  if (!badPreset.ok) assert.equal(badPreset.code, "FOLLOW_CARD_INVALID_OPTION");

  const badTheme = buildFollowCardLayout({ ...base(), theme: "neon" as never });
  if (!badTheme.ok) assert.equal(badTheme.code, "FOLLOW_CARD_INVALID_OPTION");

  const badAvatar = buildFollowCardLayout({ ...base(), avatarDataUrl: "javascript:alert(1)" });
  if (!badAvatar.ok) assert.equal(badAvatar.code, "FOLLOW_CARD_INVALID_OPTION");

  const tooLong = buildFollowCardLayout({ ...base(), payload: "x".repeat(4000) });
  if (!tooLong.ok) assert.equal(tooLong.code, "FOLLOW_CARD_CAPACITY");
});

test("renderFollowCardHtml emits token variables and a module per dark cell", () => {
  const card = okPlan(base());
  const html = renderFollowCardHtml(card, { theme: card.theme, tokens: TOKENS });
  const outside = html.replace(/:root\s*\{[^}]*\}/u, "");
  assert.ok(!HEX.test(outside), "literal hex outside token definitions");
  assert.ok(!RGB.test(outside), "literal rgb/hsl outside token definitions");
  assert.ok(html.includes("var(--follow-qr-dark)"));
  assert.ok(html.includes("var(--follow-qr-light)"));
  assert.ok(html.includes(`data-width="${card.width}"`));
  assert.ok(html.includes(`data-height="${card.height}"`));
  assert.ok(html.includes(`data-quiet-zone="${FOLLOW_CARD_QUIET_ZONE}"`));
  assert.ok(html.includes("关注我，一起写作"));
  const modules = html.match(/<rect class="follow-qr-module"/gu) ?? [];
  assert.equal(modules.length, countDarkModules(card));
  assert.ok(html.includes(`data-module-count="${countDarkModules(card)}"`));
});
