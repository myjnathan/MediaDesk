import assert from "node:assert/strict";
import test from "node:test";
import type {
  StudioCodeCardRenderResponse,
  StudioCodeCardSaveResponse,
} from "../apps/desktop/src/shared/ipc-studio-types.ts";
import type { TokenMap } from "../packages/core/src/studio/tokens.ts";
import { tokenizeCode } from "../packages/core/src/studio/code-highlight.ts";
import {
  CODE_CARD_FONT_SIZE,
  buildCodeCard,
  parseCodeCardSelection,
  renderCodeCardHtml,
  type CodeCardOptions,
} from "../packages/core/src/studio/code-card.ts";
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
const SAMPLE = 'const x = "hi" // note';

function baseOptions(overrides: Partial<CodeCardOptions> = {}): CodeCardOptions {
  return {
    code: SAMPLE,
    language: "ts",
    ratio: "auto",
    theme: "apple",
    ...overrides,
  };
}

test("tokenizeCode returns exact spans for keyword/operator/string/comment", () => {
  const tokens = tokenizeCode(SAMPLE, "ts");
  for (const token of tokens) {
    assert.equal(SAMPLE.slice(token.start, token.end), token.text);
  }
  assert.equal(tokens.map((token) => token.text).join(""), SAMPLE);
  const kinds = new Set(tokens.map((token) => token.kind));
  for (const kind of ["keyword", "operator", "string", "comment"] as const) {
    assert.ok(kinds.has(kind), `missing ${kind} token`);
  }
  assert.deepEqual(tokenizeCode(SAMPLE, "ts"), tokenizeCode(SAMPLE, "ts"));
});

test("tokenizeCode falls back to one plain token for an unknown language", () => {
  const tokens = tokenizeCode("fn main() {}", "rust");
  assert.equal(tokens.length, 1);
  assert.equal(tokens[0]!.kind, "plain");
  assert.equal(tokens[0]!.text, "fn main() {}");
});

test("parseCodeCardSelection extracts a fenced block's language and code", () => {
  const fenced = "```ts\nconst x = 1;\n```";
  const parsed = parseCodeCardSelection(fenced);
  assert.ok(parsed);
  assert.equal(parsed!.language, "ts");
  assert.equal(parsed!.code, "const x = 1;");
  assert.match(parsed!.filename, /\.ts$/);
  const bare = parseCodeCardSelection("console.log(1)");
  assert.equal(bare?.language, "plain");
  assert.equal(parseCodeCardSelection("   "), null);
});

test("buildCodeCard rejects invalid ratios and out-of-bounds padding without throwing", () => {
  const badRatio = buildCodeCard(baseOptions({ ratio: "tall" as never }));
  assert.equal(badRatio.ok, false);
  if (!badRatio.ok) assert.equal(badRatio.code, "CODE_CARD_INVALID_OPTION");

  for (const padding of [0, 15, 121, 9999, Number.NaN]) {
    const bad = buildCodeCard(baseOptions({ padding }));
    assert.equal(bad.ok, false, `padding ${padding} accepted`);
    if (!bad.ok) assert.equal(bad.code, "CODE_CARD_INVALID_OPTION");
  }

  const badLanguage = buildCodeCard(baseOptions({ language: "rust" as never }));
  assert.equal(badLanguage.ok, false);
  if (!badLanguage.ok) assert.equal(badLanguage.code, "CODE_CARD_INVALID_OPTION");
});

test("buildCodeCard treats whitespace-only code as CODE_CARD_EMPTY_CODE", () => {
  const result = buildCodeCard(baseOptions({ code: "   \n\t\n  " }));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "CODE_CARD_EMPTY_CODE");
});

test("buildCodeCard is deterministic and never splits a long token", () => {
  const long = `"${"x".repeat(300)}"`;
  const options = baseOptions({
    code: `const value = ${long};`,
    lineNumbers: true,
    filename: "app.ts",
  });
  const first = buildCodeCard(options);
  const second = buildCodeCard(options);
  assert.deepEqual(first, second);
  if (!first.ok) return;
  const card = first.card;
  assert.equal(card.fontSize, CODE_CARD_FONT_SIZE);
  assert.equal(card.lineCount, card.lines.length);
  const holder = card.lines.filter((line) => line.text.includes("x".repeat(300)));
  assert.equal(holder.length, 1, "the 300-character token must stay on one line");
  assert.ok(holder[0]!.text.includes("x".repeat(300)));
});

test("renderCodeCardHtml escapes markup and uses only studio tokens", () => {
  const built = buildCodeCard(
    baseOptions({
      code: 'const bad = "<script>alert(1)</script>&"; // <b>note</b>',
      lineNumbers: true,
      filename: "app.ts",
    }),
  );
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const html = renderCodeCardHtml(built.card, { theme: "apple", tokens: TOKENS });
  assert.ok(!html.includes("<script>"), "raw script tag must be escaped");
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(html.includes("&amp;"));
  assert.ok(html.includes("code-token-keyword"));
  assert.ok(html.includes('data-line-numbers="true"'));
  const withoutTokens = html.replace(/:root\s*\{[^}]*\}/u, "");
  assert.ok(!HEX.test(withoutTokens), "literal hex outside the token block");
  assert.ok(!RGB.test(withoutTokens), "literal rgb/hsl outside the token block");
  assert.ok(html.includes("var(--studio-bg)"));
  assert.ok(html.includes("var(--studio-accent)"));
});

test("studio:code-card-render is valid, deterministic and never pushes", async () => {
  let scheduleCalls = 0;
  const harness = await makeStudioHarness({
    captureCardHtml: async () => PNG_DATA_URL,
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
    code: SAMPLE,
    language: "ts",
    ratio: "auto",
    theme: "apple",
    lineNumbers: true,
    filename: "app.ts",
    draftId: harness.draftId,
  };
  const first = expectOk<StudioCodeCardRenderResponse>(
    await harness.handlers["studio:code-card-render"](payload),
  );
  const second = expectOk<StudioCodeCardRenderResponse>(
    await harness.handlers["studio:code-card-render"](payload),
  );
  assert.equal(first.html, second.html, "repeated render must be byte-identical");
  assert.equal(first.width, second.width);
  assert.equal(first.lineCount, second.lineCount);
  assert.ok(first.lines.length > 0);
  assert.ok(first.pngDataUrl?.startsWith("data:image/png;base64,"));
  assert.equal(harness.pushes.length, 0, "code card render must never push drafts");
  assert.equal(scheduleCalls, 0, "code card render must never touch the schedule");
});

test("studio:code-card-render rejects malformed payloads with INVALID_PAYLOAD", async () => {
  const harness = await makeStudioHarness({ captureCardHtml: async () => PNG_DATA_URL });
  const invalid: unknown[] = [
    null,
    [],
    { code: 42, language: "ts", ratio: "auto", theme: "apple" },
    { code: "x", language: "rust", ratio: "auto", theme: "apple" },
    { code: "x", language: "ts", ratio: "tall", theme: "apple" },
    { code: "x", language: "ts", ratio: "auto", theme: "neon" },
    { code: "x", language: "ts", ratio: "auto", theme: "apple", padding: 1 },
    { code: "x", language: "ts", ratio: "auto", theme: "apple", draftId: 7 },
  ];
  for (const payload of invalid) {
    const result = await harness.handlers["studio:code-card-render"](payload);
    assert.equal(result.ok, false, `payload accepted: ${JSON.stringify(payload)}`);
    if (!result.ok) assert.equal(result.error.code, "INVALID_PAYLOAD");
  }
  assert.equal(harness.pushes.length, 0);
});

test("studio:code-card-save stores one deduped PNG in 代码卡片 and pushes nothing", async () => {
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
    code: SAMPLE,
    language: "ts",
    ratio: "auto",
    theme: "apple",
    lineNumbers: true,
    filename: "app.ts",
  };
  const first = expectOk<StudioCodeCardSaveResponse>(
    await harness.handlers["studio:code-card-save"](payload),
  );
  assert.equal(first.deduped, false);
  assert.match(first.asset.fileName, /^code-ts-\d+x\d+\.png$/);
  assert.equal(first.asset.folder, "代码卡片");

  const afterFirst = await harness.mediaLibrary.listAssets();
  assert.equal(afterFirst.length, 1);

  const second = expectOk<StudioCodeCardSaveResponse>(
    await harness.handlers["studio:code-card-save"](payload),
  );
  assert.equal(second.deduped, true);
  assert.equal(second.asset.id, first.asset.id);
  const afterSecond = await harness.mediaLibrary.listAssets();
  assert.equal(afterSecond.length, 1, "identical bytes must not create a second record");

  const before = afterSecond.length;
  const invalid = await harness.handlers["studio:code-card-save"]({ ...payload, code: "   " });
  assert.equal(invalid.ok, false);
  if (!invalid.ok) assert.equal(invalid.error.code, "INVALID_PAYLOAD");
  assert.equal((await harness.mediaLibrary.listAssets()).length, before);
  assert.equal(harness.pushes.length, 0, "code card save must never push drafts");
  assert.equal(scheduleCalls, 0, "code card save must never touch the schedule");
});

test("studio:code-card-save refuses to run without a media library", async () => {
  const harness = await makeStudioHarness({ captureCardHtml: async () => PNG_DATA_URL });
  const result = await harness.handlers["studio:code-card-save"]({
    code: SAMPLE,
    language: "ts",
    ratio: "auto",
    theme: "apple",
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, "INTERNAL_ERROR");
});
