import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type {
  StudioChartCardRenderResponse,
  StudioChartCardSaveResponse,
} from "../apps/desktop/src/shared/ipc-studio-types.ts";
import type { TokenMap } from "../packages/core/src/studio/tokens.ts";
import {
  CHART_RATIOS,
  buildChartCard,
  formatChartValue,
  parseChartTable,
  type ChartCardOptions,
} from "../packages/core/src/studio/chart-card.ts";
import { deriveSeriesPalette, renderChartCardSvg } from "../packages/core/src/studio/chart-render.ts";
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

const HEX = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/u;
const RGB = /\b(?:rgb|rgba|hsl|hsla)\(/iu;
const RGB_TUPLE = /\[\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\]/u;

const SAMPLE = "类别,数值\n一月,30\n二月,20\n三月,50";

function options(overrides: Partial<ChartCardOptions> = {}): ChartCardOptions {
  return { data: SAMPLE, chartType: "bar", ratio: "xhs", theme: "apple", ...overrides };
}

function assertClose(actual: number, expected: number, message: string, eps = 1e-6): void {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `${message}: expected ${expected}, got ${actual}`,
  );
}

test("parseChartTable reads CSV and Markdown tables identically", () => {
  const csv = parseChartTable(SAMPLE);
  assert.equal(csv.ok, true);
  if (!csv.ok) return;
  assert.deepEqual(csv.table.headers, ["类别", "数值"]);
  assert.deepEqual(csv.table.rows, [
    ["一月", "30"],
    ["二月", "20"],
    ["三月", "50"],
  ]);

  const markdown = parseChartTable("| 类别 | 数值 |\n| --- | --- |\n| 一月 | 30 |\n| 二月 | 20 |\n| 三月 | 50 |");
  assert.equal(markdown.ok, true);
  if (!markdown.ok) return;
  assert.deepEqual(markdown.table.headers, ["类别", "数值"]);
  assert.equal(markdown.table.rows.length, 3);
});

test("bar chart parses three series, keeps a nice top tick above the max and scales bars proportionally", () => {
  const built = buildChartCard(options());
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const card = built.card;
  assert.deepEqual(card.data.map((d) => d.value), [30, 20, 50]);
  assert.equal(card.bars.length, 3);
  assert.ok(card.axis);
  assert.ok(card.axis!.topTick >= 50, `top tick ${card.axis!.topTick} must cover 50`);
  assert.ok(card.axis!.ticks.includes(50));
  assert.equal(card.axis!.min, 0);

  const [jan, feb, mar] = card.bars;
  assert.ok(jan && feb && mar);
  // Bar heights are a linear function of the value, so their ratios match 30:20:50.
  assertClose(mar.height / jan.height, 50 / 30, "50 / 30 height ratio");
  assertClose(jan.height / feb.height, 30 / 20, "30 / 20 height ratio");
  assertClose(jan.width, feb.width, "bars share a width");
  // Every bar bottoms out on the zero baseline.
  for (const bar of card.bars) assertClose(bar.y + bar.height, card.plot.y + card.plot.height, "bar baseline");
  assert.deepEqual(card.labels.map((label) => label.full), ["一月", "二月", "三月"]);
});

test("pie and donut slice angles are value / total * 360 and sum to 360", () => {
  for (const chartType of ["pie", "donut"] as const) {
    const built = buildChartCard(options({ chartType }));
    assert.equal(built.ok, true);
    if (!built.ok) return;
    const total = 100;
    const sum = built.card.slices.reduce((acc, slice) => acc + slice.angle, 0);
    assertClose(sum, 360, `${chartType} angle sum`, 0.01);
    for (const slice of built.card.slices) {
      assertClose(slice.angle, (slice.value / total) * 360, `${chartType} slice ${slice.index}`, 0.01);
    }
    assert.deepEqual(built.card.slices.map((slice) => slice.value), [30, 20, 50]);
  }
});

test("negative values render below the zero baseline while positives stay above it", () => {
  const built = buildChartCard(options({ data: "类别,数值\n亏损,-20\n盈利,40" }));
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const [loss, profit] = built.card.bars;
  assert.ok(loss && profit);
  assert.ok(built.card.axis!.min < 0, "axis must extend below zero");
  const zeroBaseline = profit.y + profit.height;
  // The negative bar's top and the positive bar's bottom both sit on zero.
  assertClose(loss.y, zeroBaseline, "negative bar top meets zero baseline");
  assertClose(profit.y, built.card.plot.y, "positive bar top at plot top");
  assertClose(loss.y + loss.height, built.card.plot.y + built.card.plot.height, "negative bar reaches bottom");
});

test("a single-row table still produces one positive bar", () => {
  const built = buildChartCard(options({ data: "类别,数值\n唯一,42" }));
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.card.data.length, 1);
  assert.equal(built.card.bars.length, 1);
  assert.ok(built.card.bars[0]!.width > 0);
  assert.ok(built.card.bars[0]!.height > 0);
});

test("all-zero pie data is rejected as empty and unparseable data as invalid", () => {
  const empty = buildChartCard(options({ chartType: "pie", data: "类别,数值\nA,0\nB,0" }));
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.code, "CHART_EMPTY_DATA");

  const nonNumeric = buildChartCard(options({ data: "类别,数值\n一月,abc" }));
  assert.equal(nonNumeric.ok, false);
  if (!nonNumeric.ok) assert.equal(nonNumeric.code, "CHARTS_INVALID_DATA");

  const blank = buildChartCard(options({ data: "   \n\t" }));
  assert.equal(blank.ok, false);
  if (!blank.ok) assert.equal(blank.code, "CHARTS_INVALID_DATA");
});

test("formatChartValue applies thousands separators, percent and unit suffixes", () => {
  const format = { thousands: true, percent: false, unit: " 次", decimals: 0 };
  assert.equal(formatChartValue(12345, 100000, format), "12,345 次");
  const percent = { thousands: false, percent: true, unit: "", decimals: 1 };
  assert.equal(formatChartValue(30, 100, percent), "30.0%");
});

test("series colours are derived from the token map, not literals in source", () => {
  const palette = deriveSeriesPalette(TOKENS, 3);
  assert.equal(palette.length, 3);
  for (const color of palette) assert.match(color, /^#[0-9a-f]{6}$/u);

  const shifted = deriveSeriesPalette({ ...TOKENS, "--studio-accent": "#ff5500" }, 3);
  assert.notDeepEqual(palette, shifted, "changing the accent token must change the palette");

  const built = buildChartCard(options());
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const svg = renderChartCardSvg(built.card, { theme: "apple", tokens: TOKENS });
  assert.ok(svg.includes(`fill="${palette[0]}"`), "first bar uses the derived series colour");

  // No literal colour constants belong in the domain or renderer modules.
  for (const relative of [
    "../packages/core/src/studio/chart-model.ts",
    "../packages/core/src/studio/chart-card.ts",
    "../packages/core/src/studio/chart-render.ts",
  ]) {
    const source = readFileSync(new URL(relative, import.meta.url), "utf8");
    assert.ok(!HEX.test(source), `${relative} contains a literal hex colour`);
    assert.ok(!RGB.test(source), `${relative} contains a literal rgb/hsl colour`);
    assert.ok(!RGB_TUPLE.test(source), `${relative} contains a literal numeric RGB tuple`);
  }
});

test("a token map without a resolvable accent colour refuses to invent one", () => {
  assert.throws(
    () => deriveSeriesPalette({ ...TOKENS, "--studio-accent": "not-a-colour" }, 3),
    /--studio-accent/u,
  );
});

test("long CJK category labels are truncated with a single ellipsis but keep the full text", () => {
  const long = "这是一个非常非常长的类别名称超过十三个字";
  const built = buildChartCard(options({ data: `类别,数值\n${long},30\n短,20\n中,50` }));
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const label = built.card.labels[0]!;
  assert.equal(label.full, long);
  assert.notEqual(label.text, long);
  assert.ok(label.text.endsWith("…"), `expected ellipsis, got "${label.text}"`);
  assert.ok(label.text.length < long.length);
  assert.ok(!label.text.endsWith("……"));
});

test("rebuilding the same input is byte-identical and chart type preserves the data", () => {
  const first = buildChartCard(options());
  const second = buildChartCard(options());
  assert.deepEqual(first, second);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  if (!first.ok || !second.ok) return;
  assert.equal(
    renderChartCardSvg(first.card, { theme: "apple", tokens: TOKENS }),
    renderChartCardSvg(second.card, { theme: "apple", tokens: TOKENS }),
  );

  const pie = buildChartCard(options({ chartType: "pie" }));
  assert.equal(pie.ok, true);
  if (!pie.ok) return;
  assert.deepEqual(pie.card.data, first.card.data);
});

test("ratio presets resolve to the documented canvases", () => {
  assert.deepEqual(
    { w: CHART_RATIOS.xhs.width, h: CHART_RATIOS.xhs.height },
    { w: 1080, h: 1440 },
  );
  assert.deepEqual(
    { w: CHART_RATIOS.square.width, h: CHART_RATIOS.square.height },
    { w: 1080, h: 1080 },
  );
  assert.deepEqual(
    { w: CHART_RATIOS.wide.width, h: CHART_RATIOS.wide.height },
    { w: 1080, h: 608 },
  );
});

test("studio:chart-card-render returns svg plus a captured PNG only when a capture is wired", async () => {
  const withCapture = await makeStudioHarness({ captureCardHtml: async () => PNG_DATA_URL });
  const rendered = expectOk<StudioChartCardRenderResponse>(
    await withCapture.handlers["studio:chart-card-render"]({
      data: SAMPLE,
      chartType: "bar",
      ratio: "xhs",
      theme: "apple",
      title: "月度数据复盘",
    }),
  );
  assert.equal(rendered.width, 1080);
  assert.equal(rendered.height, 1440);
  assert.equal(rendered.chartType, "bar");
  assert.equal(rendered.data.length, 3);
  assert.equal(rendered.bars.length, 3);
  assert.equal(rendered.labels.length, 3);
  assert.ok(rendered.svg.includes("<svg"));
  assert.ok(rendered.html.startsWith("<!doctype html>"), "html field must hold the capture-ready document");
  assert.ok(rendered.html.includes(rendered.svg), "html must embed the same SVG as the structured preview");
  assert.equal(rendered.pngDataUrl, PNG_DATA_URL);

  const withoutCapture = await makeStudioHarness();
  const svgOnly = expectOk<StudioChartCardRenderResponse>(
    await withoutCapture.handlers["studio:chart-card-render"]({
      data: SAMPLE,
      chartType: "pie",
      ratio: "square",
      theme: "apple",
    }),
  );
  assert.ok(svgOnly.svg.includes("<svg"));
  assert.equal(svgOnly.pngDataUrl, undefined);
});

test("studio:chart-card-render maps empty pie data to INVALID_PAYLOAD", async () => {
  const harness = await makeStudioHarness();
  const result = await harness.handlers["studio:chart-card-render"]({
    data: "类别,数值\nA,0\nB,0",
    chartType: "pie",
    ratio: "xhs",
    theme: "apple",
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, "INVALID_PAYLOAD");
});

test("studio:chart-card-save stores one deduped PNG in the 图表卡片 folder and never pushes", async () => {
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

  const payload = { data: SAMPLE, chartType: "bar" as const, ratio: "xhs" as const, theme: "apple" as const, title: "月度数据复盘" };
  const first = expectOk<StudioChartCardSaveResponse>(
    await harness.handlers["studio:chart-card-save"](payload),
  );
  assert.equal(first.deduped, false);
  assert.match(first.asset.fileName, /^chart-bar-1080x1440\.png$/u);
  assert.equal(first.asset.folder, "图表卡片");

  const afterFirst = await harness.mediaLibrary.listAssets();
  assert.equal(afterFirst.length, 1);

  const second = expectOk<StudioChartCardSaveResponse>(
    await harness.handlers["studio:chart-card-save"](payload),
  );
  assert.equal(second.deduped, true);
  assert.equal(second.asset.id, first.asset.id);

  const afterSecond = await harness.mediaLibrary.listAssets();
  assert.equal(afterSecond.length, 1, "identical bytes must not create a second record");
  assert.equal(harness.pushes.length, 0, "chart card save must never push drafts");
  assert.equal(scheduleCalls, 0, "chart card save must never touch the schedule store");
});

test("studio:chart-card-save refuses to run without a media library", async () => {
  const harness = await makeStudioHarness({ captureCardHtml: async () => PNG_DATA_URL });
  const result = await harness.handlers["studio:chart-card-save"]({
    data: SAMPLE,
    chartType: "bar",
    ratio: "xhs",
    theme: "apple",
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, "INTERNAL_ERROR");
});
