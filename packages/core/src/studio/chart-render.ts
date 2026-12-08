// Deterministic SVG renderer for data chart cards. Every series colour here is
// blended at render time from the resolved StudioTheme token map, so the module
// carries no colour literals: change the tokens and the series colours follow.
import { escapeHtml } from "./markdown.ts";
import { STUDIO_TOKEN_NAMES, type StudioTheme, type TokenMap } from "./tokens.ts";
import type { ChartCard, ChartLegendItem } from "./chart-card.ts";

type Rgb = [number, number, number];

const PAD_TEXT = 64;

function parseColor(value: string): Rgb | null {
  const text = value.trim();
  const long = /^#([0-9a-f]{6})$/iu.exec(text);
  if (long) {
    const hex = long[1]!;
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
  }
  const short = /^#([0-9a-f]{3})$/iu.exec(text);
  if (short) {
    const hex = short[1]!;
    return [parseInt(hex[0]! + hex[0]!, 16), parseInt(hex[1]! + hex[1]!, 16), parseInt(hex[2]! + hex[2]!, 16)];
  }
  return null;
}

function toHex(rgb: Rgb): string {
  const channel = (value: number): string =>
    Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
  return `#${channel(rgb[0])}${channel(rgb[1])}${channel(rgb[2])}`;
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function tokenColor(tokens: TokenMap, name: string): Rgb | null {
  const value = tokens[name];
  return typeof value === "string" ? parseColor(value) : null;
}

// Derive `count` distinct series colours purely from the resolved token map.
// Throwing when the accent token is missing keeps every colour token-derived
// instead of sneaking a literal default in here.
export function deriveSeriesPalette(tokens: TokenMap, count: number): string[] {
  const accent = tokenColor(tokens, "--studio-accent");
  if (!accent) throw new Error("chart series palette requires a resolvable --studio-accent token");
  const title = tokenColor(tokens, "--studio-title") ?? accent;
  const bg = tokenColor(tokens, "--studio-bg") ?? accent;
  const muted = tokenColor(tokens, "--studio-muted") ?? title;
  const anchors: Rgb[] = [
    accent,
    mix(accent, title, 0.4),
    mix(accent, bg, 0.38),
    mix(accent, title, 0.62),
    mix(accent, muted, 0.35),
    mix(accent, bg, 0.62),
  ];
  const palette: string[] = [];
  const total = Math.max(1, count);
  for (let index = 0; index < total; index += 1) {
    const base = anchors[index % anchors.length]!;
    const extra = Math.floor(index / anchors.length) * 0.12;
    palette.push(toHex(extra > 0 ? mix(base, title, Math.min(0.6, extra)) : base));
  }
  return palette;
}

export interface RenderChartCardOptions {
  theme: StudioTheme;
  tokens: TokenMap;
  fonts?: { title?: string; body?: string };
}

function tokenDeclarations(tokens: TokenMap): string {
  const declarations: string[] = [];
  for (const name of STUDIO_TOKEN_NAMES) {
    const value = tokens[name];
    if (typeof value === "string" && value.length > 0) declarations.push(`${name}: ${value};`);
  }
  return `:root { ${declarations.join(" ")} }`;
}

function seriesColor(card: ChartCard, dataIndex: number, palette: string[], legend: ChartLegendItem[]): string {
  const datum = card.data[dataIndex];
  const key = datum ? (datum.group ?? datum.category) : "";
  const match = legend.find((item) => item.label === key) ?? legend[0];
  return palette[match ? match.seriesIndex : 0] ?? palette[0]!;
}

function arcPath(cx: number, cy: number, outer: number, inner: number, start: number, end: number): string {
  const sweep = Math.min(359.999, Math.max(-359.999, end - start));
  const a0 = ((start - 90) * Math.PI) / 180;
  const a1 = ((start + sweep - 90) * Math.PI) / 180;
  const outerStart = [cx + outer * Math.cos(a0), cy + outer * Math.sin(a0)];
  const outerEnd = [cx + outer * Math.cos(a1), cy + outer * Math.sin(a1)];
  const innerEnd = [cx + inner * Math.cos(a1), cy + inner * Math.sin(a1)];
  const innerStart = [cx + inner * Math.cos(a0), cy + inner * Math.sin(a0)];
  const large = Math.abs(sweep) > 180 ? 1 : 0;
  return [
    `M ${outerStart[0]!.toFixed(2)} ${outerStart[1]!.toFixed(2)}`,
    `A ${outer} ${outer} 0 ${large} 1 ${outerEnd[0]!.toFixed(2)} ${outerEnd[1]!.toFixed(2)}`,
    `L ${innerEnd[0]!.toFixed(2)} ${innerEnd[1]!.toFixed(2)}`,
    `A ${inner} ${inner} 0 ${large} 0 ${innerStart[0]!.toFixed(2)} ${innerStart[1]!.toFixed(2)}`,
    "Z",
  ].join(" ");
}

export function renderChartCardSvg(card: ChartCard, options: RenderChartCardOptions): string {
  const palette = deriveSeriesPalette(options.tokens, Math.max(1, card.legend.length));
  const parts: string[] = [];
  const push = (line: string): void => {
    parts.push(line);
  };

  const titleBaseline = PAD_TEXT + 42;
  const subtitleBaseline = titleBaseline + (card.title.length > 0 ? 52 : 0) + 22;

  push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${card.width} ${card.height}"` +
      ` width="${card.width}" height="${card.height}" role="img"` +
      ` data-chart-type="${card.chartType}" data-ratio="${card.ratio}" data-theme="${card.theme}">`,
  );
  push(`<rect class="chart-bg" x="0" y="0" width="${card.width}" height="${card.height}" fill="var(--studio-bg)" />`);

  if (card.title.length > 0) {
    push(
      `<text class="chart-title" x="${PAD_TEXT}" y="${titleBaseline}" fill="var(--studio-title)"` +
        ` font-size="52" font-weight="700">${escapeHtml(card.title)}</text>`,
    );
  }
  if (card.subtitle.length > 0) {
    push(
      `<text class="chart-subtitle" x="${PAD_TEXT}" y="${subtitleBaseline}" fill="var(--studio-muted)"` +
        ` font-size="30">${escapeHtml(card.subtitle)}</text>`,
    );
  }

  const isPolar = card.chartType === "pie" || card.chartType === "donut";
  if (isPolar) {
    const cx = card.plot.x + card.plot.width / 2;
    const cy = card.plot.y + card.plot.height / 2;
    const outer = Math.min(card.plot.width, card.plot.height) * 0.44;
    const inner = card.chartType === "donut" ? outer * 0.55 : 0;
    for (const slice of card.slices) {
      const fill = seriesColor(card, slice.index, palette, card.legend);
      push(
        `<path class="chart-slice" data-index="${slice.index}" data-value="${slice.value}"` +
          ` data-angle="${slice.angle.toFixed(4)}" d="${arcPath(cx, cy, outer, inner, slice.startAngle, slice.endAngle)}"` +
          ` fill="${fill}" stroke="var(--studio-bg)" stroke-width="2" />`,
      );
    }
    if (card.chartType === "donut") {
      push(
        `<circle class="chart-donut-hole" cx="${cx}" cy="${cy}" r="${(inner * 0.9).toFixed(2)}" fill="var(--studio-bg)" />`,
      );
    }
  } else {
    const isHorizontal = card.chartType === "horizontal-bar";
    for (const tick of card.axisTicks) {
      if (isHorizontal) {
        push(
          `<line class="chart-grid" x1="${tick.x.toFixed(2)}" y1="${card.plot.y}"` +
            ` x2="${tick.x.toFixed(2)}" y2="${(card.plot.y + card.plot.height).toFixed(2)}"` +
            ` stroke="var(--studio-rule)" stroke-width="1" />`,
        );
        push(
          `<text class="chart-axis-label" x="${tick.x.toFixed(2)}" y="${(card.plot.y + card.plot.height + 34).toFixed(2)}"` +
            ` fill="var(--studio-muted)" font-size="22" text-anchor="middle">${escapeHtml(tick.label)}</text>`,
        );
      } else {
        push(
          `<line class="chart-grid" x1="${card.plot.x}" y1="${tick.y.toFixed(2)}"` +
            ` x2="${(card.plot.x + card.plot.width).toFixed(2)}" y2="${tick.y.toFixed(2)}"` +
            ` stroke="var(--studio-rule)" stroke-width="1" />`,
        );
        push(
          `<text class="chart-axis-label" x="${(card.plot.x - 16).toFixed(2)}" y="${(tick.y + 7).toFixed(2)}"` +
            ` fill="var(--studio-muted)" font-size="22" text-anchor="end">${escapeHtml(tick.label)}</text>`,
        );
      }
    }

    if (card.chartType === "line") {
      if (card.points.length > 0) {
        const points = card.points.map((point) => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(" ");
        push(
          `<polyline class="chart-line" points="${points}" fill="none"` +
            ` stroke="${palette[0]}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round" />`,
        );
      }
      for (const point of card.points) {
        push(
          `<circle class="chart-point" data-index="${point.index}" data-value="${point.value}"` +
            ` cx="${point.x.toFixed(2)}" cy="${point.y.toFixed(2)}" r="7" fill="${seriesColor(card, point.index, palette, card.legend)}" />`,
        );
      }
    } else {
      for (const bar of card.bars) {
        push(
          `<rect class="chart-bar" data-index="${bar.index}" data-value="${bar.value}"` +
            ` data-category="${escapeHtml(bar.category)}" x="${bar.x.toFixed(2)}" y="${bar.y.toFixed(2)}"` +
            ` width="${bar.width.toFixed(2)}" height="${bar.height.toFixed(2)}"` +
            ` rx="6" fill="${seriesColor(card, bar.index, palette, card.legend)}" />`,
        );
      }
    }

    for (const label of card.labels) {
      const anchor = isHorizontal ? "end" : "middle";
      push(
        `<text class="chart-label" data-full="${escapeHtml(label.full)}" x="${label.x.toFixed(2)}"` +
          ` y="${label.y.toFixed(2)}" fill="var(--studio-fg)" font-size="24" text-anchor="${anchor}">${escapeHtml(label.text)}</text>`,
      );
    }
  }

  for (const item of card.legend) {
    const fill = palette[item.seriesIndex] ?? palette[0]!;
    push(
      `<g class="chart-legend-item" data-index="${item.seriesIndex}" data-row="${item.row}">` +
        `<rect class="chart-legend-swatch" x="${item.x.toFixed(2)}" y="${(item.y - 10).toFixed(2)}"` +
        ` width="18" height="18" rx="4" fill="${fill}" />` +
        `<text class="chart-legend-label" x="${(item.x + 28).toFixed(2)}" y="${(item.y + 6).toFixed(2)}"` +
        ` fill="var(--studio-fg)" font-size="24">${escapeHtml(item.label)}</text>` +
        "</g>",
    );
  }

  if (card.source.length > 0) {
    push(
      `<text class="chart-source" x="${PAD_TEXT}" y="${card.height - PAD_TEXT + 8}"` +
        ` fill="var(--studio-muted)" font-size="22">${escapeHtml(card.source)}</text>`,
    );
  }

  push("</svg>");
  return parts.join("\n");
}

export function renderChartCardHtml(card: ChartCard, options: RenderChartCardOptions): string {
  const px = (value: number): string => `${value}px`;
  const bodyFont =
    options.fonts?.body ??
    '-apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", "Microsoft YaHei", sans-serif';
  const svg = renderChartCardSvg(card, options);
  return [
    "<!doctype html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8" />',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'" />',
    "<style>",
    tokenDeclarations(options.tokens),
    "* { box-sizing: border-box; }",
    "html, body { margin: 0; padding: 0; }",
    `body { width: ${px(card.width)}; height: ${px(card.height)}; overflow: hidden;`,
    "  background: var(--studio-bg); color: var(--studio-fg);",
    '  font-family: ' + bodyFont + '; }',
    `svg { display: block; width: ${px(card.width)}; height: ${px(card.height)}; }`,
    "</style>",
    "</head>",
    `<body class="studio-theme-${card.theme}">`,
    svg,
    "</body>",
    "</html>",
  ].join("\n");
}
