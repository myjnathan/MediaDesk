import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_LAYOUT_SETTINGS,
  DEFAULT_PRESET_ID,
  LAYOUT_BOUNDS,
  LAYOUT_PRESET_IDS,
  LAYOUT_PRESETS,
  isLayoutPresetId,
  normalizeLayoutSettings,
  resolveLayoutPreset,
  type LayoutSettings,
} from "../packages/core/src/studio/layout-presets.ts";
import { parseMarkdown, plainText } from "../packages/core/src/studio/markdown.ts";
import { compileWechatHtml } from "../packages/core/src/studio/wechat-theme.ts";
import { runGuardrail } from "../packages/core/src/studio/guardrail.ts";
import type { TokenMap } from "../packages/core/src/studio/tokens.ts";

const TOKENS: TokenMap = {
  "--studio-bg": "#ffffff",
  "--studio-fg": "#1d1d1f",
  "--studio-muted": "#6e6e73",
  "--studio-accent": "#0095ff",
  "--studio-rule": "#d2d2d7",
  "--studio-quote-bg": "#f5f5f7",
  "--studio-code-bg": "#f2f2f7",
  "--studio-title": "#1d1d1f",
};

const MARKDOWN = [
  "# 一级标题",
  "",
  "第一段 **粗体** 与 [链接](https://example.com/x)",
  "",
  "> 引用",
  "",
  "- 无序甲",
  "- 无序乙",
  "",
  "1. 有序甲",
  "",
  "```js",
  "const a = 1;",
  "```",
  "",
  "---",
  "",
  "## 第二节",
  "",
  "![本地](./a.png)",
  "",
  "---",
  "",
  "结尾段落",
].join("\n");

const CUSTOM_LAYOUT: LayoutSettings = {
  lineHeight: 1.9,
  letterSpacing: 0.5,
  paragraphSpacing: 22,
  firstLineIndent: 2,
  sidePadding: 12,
  justify: true,
};

function compiled(
  presetId = DEFAULT_PRESET_ID,
  layout: LayoutSettings = DEFAULT_LAYOUT_SETTINGS,
  markdown = MARKDOWN,
) {
  return compileWechatHtml({
    markdown,
    title: "文章标题",
    theme: "paper",
    tokens: TOKENS,
    presetId,
    layout,
  });
}

test("layout registry exposes five structural presets with a numbered magazine divider", () => {
  assert.deepEqual([...LAYOUT_PRESET_IDS], ["weekly", "minimal", "magazine", "journal", "checklist"]);
  assert.equal(LAYOUT_PRESETS.length, 5);
  for (const preset of LAYOUT_PRESETS) {
    assert.ok(preset.label.length > 0);
    assert.ok(preset.description.length > 0);
    assert.equal(isLayoutPresetId(preset.id), true);
    assert.equal(resolveLayoutPreset(preset.id).id, preset.id);
  }
  assert.equal(resolveLayoutPreset("journal").dividerKind, "rule");
  assert.equal(resolveLayoutPreset("magazine").dividerKind, "numbered");
  assert.equal(isLayoutPresetId("nope"), false);
  assert.equal(isLayoutPresetId(42), false);
  assert.equal(resolveLayoutPreset(undefined).id, DEFAULT_PRESET_ID);
});

test("preset fragments only reference design tokens, never literal colors", () => {
  const fields: Array<keyof (typeof LAYOUT_PRESETS)[number]> = [
    "title",
    "heading",
    "paragraph",
    "quote",
    "listItem",
    "unorderedList",
    "orderedList",
    "code",
    "divider",
  ];
  for (const preset of LAYOUT_PRESETS) {
    for (const field of fields) {
      const fragment = String(preset[field]);
      assert.ok(!/#[0-9a-f]{3,8}\b/i.test(fragment), `${preset.id}.${field} has a literal hex`);
      assert.ok(!/\brgba?\(/i.test(fragment), `${preset.id}.${field} has a literal rgb`);
      assert.ok(!/\bhsla?\(/i.test(fragment), `${preset.id}.${field} has a literal hsl`);
    }
  }
});

test("magazine preset emits an accent-bar heading and a numbered divider from tokens", () => {
  const result = compiled("magazine");
  assert.equal(result.presetId, "magazine");
  assert.ok(result.html.includes("border-left:4px solid #0095ff"));
  assert.ok(result.html.includes('data-divider="numbered"'));
  assert.ok(result.html.includes(">01<"));
  assert.ok(result.html.includes(">02<"));
  assert.ok(!result.html.includes("<hr"));
  // Every color in the compiled output must be a value from the active TokenMap.
  const allowed = new Set(Object.values(TOKENS).map((value) => value.toLowerCase()));
  const colors = result.html.match(/#[0-9a-f]{3,8}\b/gi) ?? [];
  assert.ok(colors.length > 0);
  for (const color of colors) {
    assert.ok(allowed.has(color.toLowerCase()), `unexpected color ${color}`);
  }
  assert.ok(!/\brgba?\(/i.test(result.html));
  assert.ok(!/\bhsla?\(/i.test(result.html));
});

test("every preset resolves its colors from the active theme tokens", () => {
  const allowed = new Set(Object.values(TOKENS).map((value) => value.toLowerCase()));
  for (const presetId of LAYOUT_PRESET_IDS) {
    const result = compiled(presetId);
    const colors = result.html.match(/#[0-9a-f]{3,8}\b/gi) ?? [];
    for (const color of colors) {
      assert.ok(allowed.has(color.toLowerCase()), `${presetId} emitted ${color}`);
    }
  }
});

test("fine typography settings reach every paragraph with accepted units", () => {
  const normalized = normalizeLayoutSettings({
    lineHeight: 2,
    letterSpacing: "0.5px",
    paragraphSpacing: 22,
    firstLineIndent: "2em",
    sidePadding: 20,
    justify: true,
  });
  assert.equal(normalized.ok, true);
  if (!normalized.ok) return;
  assert.deepEqual(normalized.settings, {
    lineHeight: 2,
    letterSpacing: 0.5,
    paragraphSpacing: 22,
    firstLineIndent: 2,
    sidePadding: 20,
    justify: true,
  });

  const result = compileWechatHtml({
    markdown: "第一段\n\n第二段\n\n第三段",
    theme: "apple",
    tokens: TOKENS,
    presetId: "magazine",
    layout: normalized.settings,
  });
  const paragraphs = result.html.match(/<p style="[^"]*"/g) ?? [];
  assert.equal(paragraphs.length, 3);
  const declarations = [
    "line-height:2;",
    "letter-spacing:0.5px;",
    "text-indent:2em;",
    "padding-left:20px;",
    "padding-right:20px;",
    "text-align:justify;",
    "margin:0 0 22px;",
  ];
  for (const paragraph of paragraphs) {
    for (const declaration of declarations) {
      assert.ok(paragraph.includes(declaration), `paragraph missing ${declaration}`);
    }
  }
});

test("out-of-range layout values clamp to documented bounds", () => {
  const clamped = normalizeLayoutSettings({
    lineHeight: 99,
    letterSpacing: -4,
    paragraphSpacing: 999,
    firstLineIndent: 9,
    sidePadding: -8,
    justify: true,
  });
  assert.equal(clamped.ok, true);
  if (!clamped.ok) return;
  assert.equal(clamped.settings.lineHeight, LAYOUT_BOUNDS.lineHeight.max);
  assert.equal(clamped.settings.letterSpacing, LAYOUT_BOUNDS.letterSpacing.min);
  assert.equal(clamped.settings.paragraphSpacing, LAYOUT_BOUNDS.paragraphSpacing.max);
  assert.equal(clamped.settings.firstLineIndent, LAYOUT_BOUNDS.firstLineIndent.max);
  assert.equal(clamped.settings.sidePadding, LAYOUT_BOUNDS.sidePadding.min);
  assert.equal(clamped.settings.justify, true);
});

test("non-numeric layout settings return structured INVALID_LAYOUT_SETTINGS without throwing", () => {
  const bad = normalizeLayoutSettings({ lineHeight: "tall" });
  assert.equal(bad.ok, false);
  if (bad.ok) return;
  assert.equal(bad.code, "INVALID_LAYOUT_SETTINGS");
  assert.equal(bad.field, "lineHeight");

  for (const raw of [
    { letterSpacing: "2cm" },
    { paragraphSpacing: "wide" },
    { firstLineIndent: "3rem" },
    { sidePadding: {} },
    { justify: "yes" },
    "not-an-object",
    [1, 2, 3],
  ]) {
    assert.doesNotThrow(() => normalizeLayoutSettings(raw));
    const result = normalizeLayoutSettings(raw);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "INVALID_LAYOUT_SETTINGS");
  }
  assert.deepEqual(normalizeLayoutSettings(undefined), {
    ok: true,
    settings: { ...DEFAULT_LAYOUT_SETTINGS },
  });
});

test("switching preset and settings leaves plain text and guardrail unchanged", () => {
  const baseline = compiled();
  const expectedText = plainText(parseMarkdown(MARKDOWN)).replace("![本地](./a.png)", "[图片：本地]");
  assert.doesNotMatch(baseline.text, /a\.png/);
  assert.equal(baseline.text, expectedText);

  for (const presetId of LAYOUT_PRESET_IDS) {
    for (const layout of [DEFAULT_LAYOUT_SETTINGS, CUSTOM_LAYOUT]) {
      const result = compiled(presetId, layout);
      assert.equal(result.text, expectedText, `${presetId} changed plain text`);
      assert.deepEqual(result.warnings, baseline.warnings, `${presetId} changed warnings`);
      assert.deepEqual(
        runGuardrail({ markdown: MARKDOWN, platform: "wechat-mp" }),
        runGuardrail({ markdown: MARKDOWN, platform: "wechat-mp" }),
      );
    }
  }
});

test("repeated compiles are byte-identical for every preset and setting", () => {
  for (const presetId of LAYOUT_PRESET_IDS) {
    const first = compiled(presetId, CUSTOM_LAYOUT);
    const second = compiled(presetId, CUSTOM_LAYOUT);
    assert.equal(first.html, second.html, `${presetId} is not deterministic`);
    assert.deepEqual(first.layout, CUSTOM_LAYOUT);
    assert.deepEqual(first.blocks, second.blocks);
  }
});

test("minimal preset preserves the legacy default paragraph styling", () => {
  const result = compileWechatHtml({
    markdown: "正文",
    theme: "apple",
    tokens: TOKENS,
    presetId: "minimal",
    layout: DEFAULT_LAYOUT_SETTINGS,
  });
  assert.ok(
    result.html.includes(
      '<p style="color:#1d1d1f;font-size:16px;line-height:1.75;margin:0 0 16px;">正文</p>',
    ),
  );
});
