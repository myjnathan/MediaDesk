// Plot geometry for data chart cards. Given a parsed table, the nice value axis,
// bar/point/slice layout and CJK-aware labels are a pure function of the input:
// rebuild the same bytes and every coordinate is identical.
import {
  CATEGORY_ALIASES,
  CHART_RATIOS,
  CHART_TYPES,
  GROUP_ALIASES,
  VALUE_ALIASES,
  findColumn,
  formatChartValue,
  normalizeFormat,
  parseChartTable,
  type ChartCard,
  type ChartCardBuildResult,
  type ChartCardOptions,
  type ChartDatum,
  type ChartErrorCode,
  type ChartLegendItem,
  type ChartSlice,
} from "./chart-model.ts";
import { STUDIO_THEMES } from "./tokens.ts";

export * from "./chart-model.ts";

const PAD = 64;
const LEGEND_ROW_HEIGHT = 44;
const LEGEND_ITEM_WIDTH = 200;
const TITLE_SIZE = 52;
const SUBTITLE_SIZE = 30;

function niceNum(range: number, round: boolean): number {
  const exponent = Math.floor(Math.log10(range));
  const fraction = range / 10 ** exponent;
  let nice: number;
  if (round) nice = fraction < 1.5 ? 1 : fraction < 3 ? 2 : fraction < 7 ? 5 : 10;
  else nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return nice * 10 ** exponent;
}

function niceScale(minValue: number, maxValue: number, maxTicks = 5): { min: number; max: number; step: number; ticks: number[] } {
  const lo = Math.min(0, minValue);
  const hi = Math.max(0, maxValue);
  if (hi === lo) return { min: 0, max: 1, step: 1, ticks: [0, 1] };
  const range = niceNum(hi - lo, false);
  const step = niceNum(range / Math.max(1, maxTicks - 1), true);
  const niceMin = Math.floor(lo / step) * step;
  const niceMax = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let value = niceMin; value <= niceMax + step / 2; value += step) {
    ticks.push(Math.round(value * 1e6) / 1e6);
  }
  return { min: niceMin, max: niceMax, step, ticks };
}

function charEm(char: string): number {
  const code = char.codePointAt(0) ?? 0;
  const cjk =
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff00 && code <= 0xffef);
  return cjk ? 1 : 0.56;
}

function truncateLabel(text: string, maxEm: number): string {
  let used = 0;
  let out = "";
  for (const char of text) {
    const em = charEm(char);
    if (used + em > maxEm) return `${out.trimEnd()}…`;
    used += em;
    out += char;
  }
  return text;
}

function seriesKeys(data: ChartDatum[]): string[] {
  const keys: string[] = [];
  for (const datum of data) {
    const key = datum.group ?? datum.category;
    if (!keys.includes(key)) keys.push(key);
  }
  return keys;
}

function buildFailure(code: ChartErrorCode, message: string): ChartCardBuildResult {
  return { ok: false, code, message };
}

export function buildChartCard(options: ChartCardOptions): ChartCardBuildResult {
  if (!(CHART_TYPES as readonly string[]).includes(options.chartType)) {
    return buildFailure("CHART_INVALID_OPTION", `unknown chart type: ${String(options.chartType)}`);
  }
  if (!Object.hasOwn(CHART_RATIOS, options.ratio)) {
    return buildFailure("CHART_INVALID_OPTION", `unknown ratio: ${String(options.ratio)}`);
  }
  if (!(STUDIO_THEMES as readonly string[]).includes(options.theme)) {
    return buildFailure("CHART_INVALID_OPTION", `unknown theme: ${String(options.theme)}`);
  }
  const parsed = parseChartTable(options.data);
  if (!parsed.ok) return buildFailure(parsed.code, parsed.message);
  const { headers, rows } = parsed.table;

  let categoryIndex = findColumn(headers, CATEGORY_ALIASES);
  let valueIndex = findColumn(headers, VALUE_ALIASES);
  let groupIndex = findColumn(headers, GROUP_ALIASES);
  if (categoryIndex < 0 && valueIndex < 0) {
    if (headers.length < 2) return buildFailure("CHARTS_INVALID_DATA", "need a category and a value column");
    categoryIndex = 0;
    valueIndex = 1;
    groupIndex = headers.length > 2 ? 2 : -1;
  } else if (valueIndex < 0) {
    valueIndex = categoryIndex === 0 ? 1 : 0;
  } else if (categoryIndex < 0) {
    categoryIndex = valueIndex === 0 ? 1 : 0;
  }

  const data: ChartDatum[] = [];
  for (const [rowIndex, row] of rows.entries()) {
    const category = (row[categoryIndex] ?? "").trim();
    const raw = (row[valueIndex] ?? "").replace(/[,\s%]/gu, "");
    if (category.length === 0 && raw.length === 0) continue;
    const value = Number(raw);
    if (!Number.isFinite(value)) {
      return buildFailure("CHARTS_INVALID_DATA", `row ${rowIndex + 1} value is not a number`);
    }
    const group = groupIndex >= 0 ? (row[groupIndex] ?? "").trim() : "";
    data.push({ category: category || `#${rowIndex + 1}`, value, group: group.length > 0 ? group : null });
  }
  if (data.length === 0) return buildFailure("CHARTS_INVALID_DATA", "the table has no data rows");

  const format = normalizeFormat(options.format);
  const preset = CHART_RATIOS[options.ratio];
  const width = preset.width;
  const height = preset.height;
  const title = typeof options.title === "string" ? options.title.trim() : "";
  const subtitle = typeof options.subtitle === "string" ? options.subtitle.trim() : "";
  const source = typeof options.source === "string" ? options.source.trim() : "";
  const total = data.reduce((sum, datum) => sum + Math.max(0, datum.value), 0);
  const keys = seriesKeys(data);

  let top = PAD;
  if (title.length > 0) top += TITLE_SIZE + 18;
  if (subtitle.length > 0) top += SUBTITLE_SIZE + 10;
  const plotTop = top + 20;
  const contentWidth = width - PAD * 2;
  const perRow = Math.max(1, Math.floor(contentWidth / LEGEND_ITEM_WIDTH));
  const legendRows = Math.max(1, Math.ceil(keys.length / perRow));
  let bottom = height - PAD;
  if (source.length > 0) bottom -= 44;
  const legendTop = bottom - legendRows * LEGEND_ROW_HEIGHT;
  const plotBottom = legendTop - 16;
  const plotHeight = Math.max(120, plotBottom - plotTop);

  const legend: ChartLegendItem[] = keys.map((label, index) => ({
    label,
    seriesIndex: index,
    x: PAD + (index % perRow) * LEGEND_ITEM_WIDTH,
    y: legendTop + Math.floor(index / perRow) * LEGEND_ROW_HEIGHT + LEGEND_ROW_HEIGHT / 2,
    row: Math.floor(index / perRow),
    width: LEGEND_ITEM_WIDTH,
  }));

  const card: ChartCard = {
    chartType: options.chartType,
    ratio: options.ratio,
    theme: options.theme,
    width,
    height,
    title,
    subtitle,
    source,
    format,
    data,
    total,
    plot: { x: PAD, y: plotTop, width: contentWidth, height: plotHeight },
    axis: null,
    axisTicks: [],
    bars: [],
    points: [],
    slices: [],
    labels: [],
    legend,
    legendRows,
  };

  if (options.chartType === "pie" || options.chartType === "donut") {
    if (total <= 0) return buildFailure("CHART_EMPTY_DATA", "the pie has no positive values");
    let cursor = 0;
    card.slices = data.map((datum, index) => {
      const angle = (Math.max(0, datum.value) / total) * 360;
      const slice: ChartSlice = {
        index,
        category: datum.category,
        value: datum.value,
        startAngle: cursor,
        endAngle: cursor + angle,
        angle,
      };
      cursor += angle;
      return slice;
    });
    return { ok: true, card };
  }

  const values = data.map((datum) => datum.value);
  const scale = niceScale(Math.min(...values), Math.max(...values));
  card.axis = {
    min: scale.min,
    max: scale.max,
    step: scale.step,
    ticks: scale.ticks,
    topTick: scale.max,
    zero: 0,
  };

  if (options.chartType === "horizontal-bar") {
    const axisGutter = 150;
    const valueGutter = 90;
    card.plot = {
      x: PAD + axisGutter,
      y: plotTop,
      width: Math.max(120, contentWidth - axisGutter - valueGutter),
      height: plotHeight,
    };
    const band = card.plot.height / data.length;
    const barHeight = band * 0.6;
    const span = scale.max - scale.min || 1;
    const zeroX = card.plot.x + ((0 - scale.min) / span) * card.plot.width;
    card.bars = data.map((datum, index) => {
      const valueX = card.plot.x + ((datum.value - scale.min) / span) * card.plot.width;
      return {
        index,
        category: datum.category,
        value: datum.value,
        x: Math.min(zeroX, valueX),
        y: card.plot.y + band * index + (band - barHeight) / 2,
        width: Math.abs(valueX - zeroX),
        height: barHeight,
      };
    });
    const labelMaxEm = axisGutter / 24;
    card.labels = data.map((datum, index) => ({
      text: truncateLabel(datum.category, labelMaxEm),
      full: datum.category,
      x: PAD + axisGutter - 16,
      y: card.plot.y + band * index + band / 2,
    }));
    card.axisTicks = scale.ticks.map((value) => ({
      value,
      label: formatChartValue(value, total, format),
      x: card.plot.x + ((value - scale.min) / span) * card.plot.width,
      y: card.plot.y + card.plot.height + 40,
    }));
    return { ok: true, card };
  }

  const band = card.plot.width / data.length;
  const valueToY = (value: number): number => {
    const span = scale.max - scale.min || 1;
    return card.plot.y + card.plot.height - ((value - scale.min) / span) * card.plot.height;
  };
  const zeroY = valueToY(0);
  const barWidth = band * 0.6;

  if (options.chartType === "bar") {
    card.bars = data.map((datum, index) => {
      const valueY = valueToY(datum.value);
      return {
        index,
        category: datum.category,
        value: datum.value,
        x: card.plot.x + band * index + (band - barWidth) / 2,
        y: Math.min(valueY, zeroY),
        width: barWidth,
        height: Math.abs(valueY - zeroY),
      };
    });
  } else {
    card.points = data.map((datum, index) => ({
      index,
      category: datum.category,
      value: datum.value,
      x: card.plot.x + band * index + band / 2,
      y: valueToY(datum.value),
    }));
  }

  const labelMaxEm = band / 24;
  card.labels = data.map((datum, index) => ({
    text: truncateLabel(datum.category, labelMaxEm),
    full: datum.category,
    x: card.plot.x + band * index + band / 2,
    y: card.plot.y + card.plot.height + 40,
  }));
  card.axisTicks = scale.ticks.map((value) => ({
    value,
    label: formatChartValue(value, total, format),
    x: card.plot.x - 16,
    y: valueToY(value),
  }));

  return { ok: true, card };
}
