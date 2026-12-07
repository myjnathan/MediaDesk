import assert from "node:assert/strict";
import test from "node:test";
import type { StudioQuoteCardSaveResponse } from "../apps/desktop/src/shared/ipc-studio-types.ts";
import type { TokenMap } from "../packages/core/src/studio/tokens.ts";
import {
  QUOTE_CARD_PADDING_BOUNDS,
  buildQuoteCard,
  fitQuoteText,
  renderQuoteCardHtml,
  type QuoteCardOptions,
} from "../packages/core/src/studio/quote-card.ts";
import { expectOk } from "./helpers/ipc-base-harness.ts";
import { PNG_DATA_URL, makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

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

const HEX = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;
const RGB = /\b(?:rgb|rgba|hsl|hsla)\(/i;

function baseOptions(overrides: Partial<QuoteCardOptions> = {}): QuoteCardOptions {
  return { text: "金句", ratio: "square", theme: "apple", align: "left", ...overrides };
}

test("fitQuoteText is deterministic for the same input", () => {
  const input = { text: "保持热爱，奔赴山海。", width: 300, height: 260, maxFontSize: 60, minFontSize: 20 };
  const first = fitQuoteText(input);
  const second = fitQuoteText(input);
  assert.deepEqual(first, second);
  assert.ok(first.lines.length > 0);
});

test("fitQuoteText breaks between CJK characters and keeps every character", () => {
  const text = "天地玄黄宇宙洪荒";
  const result = fitQuoteText({ text, width: 64, height: 1000, maxFontSize: 40, minFontSize: 40 });
  // Two CJK glyphs (~2em) cannot fit in 1.5em, so each line holds one character.
  assert.deepEqual(result.lines, Array.from(text));
  assert.equal(result.lines.join(""), text);
  assert.equal(result.truncated, false);
});

test("fitQuoteText never splits a Latin word", () => {
  const words = ["supercalifragilistic", "expandocious", "contrafibularities"];
  const text = words.join(" ");
  const result = fitQuoteText({ text, width: 240, height: 400, maxFontSize: 32, minFontSize: 32 });
  for (const line of result.lines) {
    for (const token of line.split(" ").filter((part) => part.length > 0)) {
      assert.ok(words.includes(token), `line "${line}" split word "${token}"`);
    }
  }
  assert.equal(result.lines.join(" ").replace(/\s+/gu, " ").trim(), text);
});

test("fitQuoteText keeps lineCount * lineHeight within the box at every candidate size", () => {
  const text = "短句。".repeat(40);
  const width = 360;
  const height = 300;
  for (let size = 72; size >= 24; size -= 1) {
    const result = fitQuoteText({
      text,
      width,
      height,
      maxFontSize: size,
      minFontSize: size,
    });
    const used = result.lineCount * result.lineHeight;
    assert.ok(used <= height, `size ${size}: ${used}px exceeds box ${height}px`);
    if (!result.truncated) assert.ok(result.lineCount > 0);
  }
});

test("fitQuoteText overflows to a single trailing ellipsis", () => {
  const text = "这是一段非常长的文字，用来验证截断逻辑是否正确。".repeat(6);
  const result = fitQuoteText({
    text,
    width: 200,
    height: 120,
    maxFontSize: 48,
    minFontSize: 24,
  });
  assert.equal(result.truncated, true);
  assert.ok(result.lineCount * result.lineHeight <= 120);
  const last = result.lines[result.lines.length - 1]!;
  assert.ok(last.endsWith("…"));
  assert.ok(!last.endsWith("……"));
  const ellipses = result.lines.join("").split("…").length - 1;
  assert.equal(ellipses, 1);
});

test("buildQuoteCard clamps padding to the documented bounds", () => {
  const low = buildQuoteCard(baseOptions({ padding: 0 }));
  const high = buildQuoteCard(baseOptions({ padding: 9999 }));
  assert.equal(low.ok, true);
  assert.equal(high.ok, true);
  if (low.ok) assert.equal(low.card.padding, QUOTE_CARD_PADDING_BOUNDS.min);
  if (high.ok) assert.equal(high.card.padding, QUOTE_CARD_PADDING_BOUNDS.max);
});

test("buildQuoteCard rejects invalid options without throwing", () => {
  const badRatio = buildQuoteCard({ ...baseOptions(), ratio: "wide" as never });
  assert.equal(badRatio.ok, false);
  if (!badRatio.ok) assert.equal(badRatio.code, "QUOTE_CARD_INVALID_OPTION");

  const badTheme = buildQuoteCard({ ...baseOptions(), theme: "neon" as never });
  assert.equal(badTheme.ok, false);
  if (!badTheme.ok) assert.equal(badTheme.code, "QUOTE_CARD_INVALID_OPTION");

  const badAlign = buildQuoteCard({ ...baseOptions(), align: "justify" as never });
  assert.equal(badAlign.ok, false);
  if (!badAlign.ok) assert.equal(badAlign.code, "QUOTE_CARD_INVALID_OPTION");

  const badText = buildQuoteCard({ ...baseOptions(), text: 42 as never });
  assert.equal(badText.ok, false);
  if (!badText.ok) assert.equal(badText.code, "QUOTE_CARD_INVALID_OPTION");
});

test("buildQuoteCard treats whitespace-only text as empty", () => {
  const result = buildQuoteCard({ ...baseOptions(), text: "   \n\t " });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "QUOTE_CARD_EMPTY_TEXT");
});

test("buildQuoteCard resolves the story ratio and attribution", () => {
  const result = buildQuoteCard(
    baseOptions({ ratio: "story", align: "center", author: "鲁迅", source: "热风" }),
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.card.width, 1080);
  assert.equal(result.card.height, 1920);
  assert.equal(result.card.align, "center");
  assert.equal(result.card.attribution, "— 鲁迅 · 《热风》");
});

test("renderQuoteCardHtml emits only var(--studio-*) outside the token definitions", () => {
  const built = buildQuoteCard(baseOptions({ text: "热爱可抵岁月漫长", author: "笔者" }));
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const html = renderQuoteCardHtml(built.card, { theme: "apple", tokens: TOKENS });
  const withoutTokens = html.replace(/:root\s*\{[^}]*\}/u, "");
  assert.ok(!HEX.test(withoutTokens), "literal hex outside token definitions");
  assert.ok(!RGB.test(withoutTokens), "literal rgb/hsl outside token definitions");
  assert.ok(html.includes("var(--studio-bg)"));
  assert.ok(html.includes("var(--studio-accent)"));
  assert.ok(html.includes('data-width="1080"'));
  assert.ok(html.includes("— 笔者"));
  // The token block itself resolves every supplied value.
  assert.ok(html.includes("--studio-bg: #ffffff;"));
});

test("studio:quote-card-save stores one deduped PNG and pushes nothing", async () => {
  let scheduleCalls = 0;
  const harness = await makeStudioHarness({
    captureCardHtml: async () => PNG_DATA_URL,
    withMediaLibrary: true,
    scheduleStore: {
      markReadyForDraft: async () => {
        scheduleCalls += 1;
        return {};
      },
      markAttentionForDraft: async () => {
        scheduleCalls += 1;
        return {};
      },
    },
  });

  const payload = {
    text: "人生海海，山山而川。",
    ratio: "story" as const,
    theme: "apple" as const,
    align: "center" as const,
    author: "笔者",
    source: "随笔",
  };
  const first = expectOk<StudioQuoteCardSaveResponse>(
    await harness.handlers["studio:quote-card-save"](payload),
  );
  assert.equal(first.deduped, false);
  assert.match(first.asset.fileName, /^quote-story-1080x1920\.png$/);
  assert.equal(first.asset.folder, "金句卡片");

  const afterFirst = await harness.mediaLibrary.listAssets();
  assert.equal(afterFirst.length, 1);

  const second = expectOk<StudioQuoteCardSaveResponse>(
    await harness.handlers["studio:quote-card-save"](payload),
  );
  assert.equal(second.deduped, true);
  assert.equal(second.asset.id, first.asset.id);

  const afterSecond = await harness.mediaLibrary.listAssets();
  assert.equal(afterSecond.length, 1, "identical bytes must not create a second record");
  assert.equal(harness.pushes.length, 0, "quote card save must never push drafts");
  assert.equal(scheduleCalls, 0, "quote card save must never touch the schedule store");
});

test("studio:quote-card-save refuses to run without a media library", async () => {
  const harness = await makeStudioHarness({ captureCardHtml: async () => PNG_DATA_URL });
  const result = await harness.handlers["studio:quote-card-save"]({
    text: "无素材库",
    ratio: "square",
    theme: "apple",
    align: "left",
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, "INTERNAL_ERROR");
});
