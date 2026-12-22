import type { BilingualCard, BilingualLayer } from "../../shared/bilingual.ts";

const CARD_FONT = "'PingFang SC','Hiragino Sans GB','Microsoft YaHei','Noto Sans CJK SC','Source Han Sans SC',sans-serif";
const HEX_COLOR = /#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi;

const NO_LINE_START = /^[，。、；：！？）》】」』”’…—·.,;:!?)\]}]$/;
const NO_LINE_END = /^[（《【「『“‘([{]$/;
const PAUSE_PUNCT = /^[，；：！？。]$/;
const WEAK_TAIL = /^[和的与及或但而在把被给向从到以用这那最]$/;
const ATOMIC_PATTERNS = [
  /\d{4}年\d{1,2}月\d{1,2}日|\d{1,2}月\d{1,2}日|\d{4}年\d{1,2}月|\d{4}年|\d{1,2}月|\d{1,2}日|\d{1,2}:\d{2}/g,
  /\d+(?:\.\d+)?(?:rem|kHz|MHz|GHz|px|em|ms|cm|mm|km|kg|MB|GB|KB|Hz|小时|分钟|厘米|毫米|公里|千克|%|°|℃|s|m|g|[度字张页条个次倍天时分秒米克元万亿])?/g,
  /[A-Za-z][A-Za-z0-9._-]*/g,
];
const QUOTE_PAIRS: Array<[string, string]> = [["“", "”"], ["「", "」"], ["『", "』"], ["《", "》"]];

function cssVar(name: string): string {
  if (typeof document === "undefined") return "currentColor";
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || "currentColor";
}

interface CardPalette {
  bg: string;
  ink: string;
  caption: string;
  muted: string;
  rule: string;
  line: string;
  progress: string;
  accent: string;
}

function readPalette(): CardPalette {
  return {
    bg: cssVar("--proto-card-bg"),
    ink: cssVar("--proto-card-ink"),
    caption: cssVar("--proto-card-caption"),
    muted: cssVar("--proto-card-muted"),
    rule: cssVar("--proto-card-rule"),
    line: cssVar("--proto-card-line"),
    progress: cssVar("--proto-card-progress"),
    accent: cssVar("--proto-card-accent"),
  };
}

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => {
    if (ch === "&") return "&amp;";
    if (ch === "<") return "&lt;";
    if (ch === ">") return "&gt;";
    if (ch === '"') return "&quot;";
    return "&apos;";
  });
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function renderLayer(layer: BilingualLayer): string {
  const tag = layer[0];
  const color = escapeXml(String(layer[1] ?? "currentColor"));
  if (tag === "r") {
    return `<rect x="${num(layer[2])}" y="${num(layer[3])}" width="${num(layer[4])}" height="${num(layer[5])}" fill="${color}"/>`;
  }
  if (tag === "c") {
    return `<circle cx="${num(layer[2])}" cy="${num(layer[3])}" r="${num(layer[4])}" fill="${color}"/>`;
  }
  if (tag === "p") {
    const points: string[] = [];
    for (let i = 2; i < layer.length; i += 2) points.push(`${num(layer[i])},${num(layer[i + 1])}`);
    return `<polygon points="${points.join(" ")}" fill="${color}"/>`;
  }
  const dash = num(layer[7]) > 0 ? ` stroke-dasharray="${num(layer[7])} ${num(layer[7])}"` : "";
  return `<line x1="${num(layer[2])}" y1="${num(layer[3])}" x2="${num(layer[4])}" y2="${num(layer[5])}" stroke="${color}" stroke-width="${num(layer[6])}" stroke-linecap="round"${dash}/>`;
}

function layerColors(layers: readonly BilingualLayer[]): string[] {
  const artwork = layers.map(renderLayer).join("");
  return artwork.match(HEX_COLOR) ?? [];
}

function computeAccent(layers: readonly BilingualLayer[], fallback: string): string {
  const palette: Record<string, number> = {};
  for (const raw of layerColors(layers)) {
    const h = raw.length === 4 ? `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}` : raw.toLowerCase();
    const r = parseInt(h.slice(1, 3), 16);
    const g = parseInt(h.slice(3, 5), 16);
    const b = parseInt(h.slice(5, 7), 16);
    const ch = Math.max(r, g, b) - Math.min(r, g, b);
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    if (ch >= 24 && l >= 25 && l <= 225) palette[h] = (palette[h] ?? 0) + 1 + ch / 255;
  }
  const topHex = Object.keys(palette).sort((a, b) => (palette[b] ?? 0) - (palette[a] ?? 0))[0];
  if (!topHex) return fallback;
  const rgb = [1, 3, 5].map((i) => parseInt(topHex.slice(i, i + 2), 16));
  const lum = 0.299 * (rgb[0] ?? 0) + 0.587 * (rgb[1] ?? 0) + 0.114 * (rgb[2] ?? 0);
  const scale = lum > 155 ? 145 / lum : 1;
  return `#${rgb.map((v) => Math.round(v * scale).toString(16).padStart(2, "0")).join("")}`;
}

function charVisualWidth(ch: string): number {
  return (ch.codePointAt(0) ?? 0) <= 0x7f ? 0.58 : 1;
}

function collectAtomicRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  for (const base of ATOMIC_PATTERNS) {
    const regex = new RegExp(base.source, base.flags);
    for (const match of text.matchAll(regex)) {
      if (match.index === undefined) continue;
      const start = Array.from(text.slice(0, match.index)).length;
      const end = start + Array.from(match[0]).length;
      if (end - start > 1) ranges.push([start, end]);
    }
  }
  return ranges;
}

function collectQuoteRanges(chars: string[]): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  for (const [open, close] of QUOTE_PAIRS) {
    const stack: number[] = [];
    for (let i = 0; i < chars.length; i += 1) {
      if (chars[i] === open) stack.push(i);
      else if (chars[i] === close && stack.length > 0) ranges.push([stack.pop() ?? 0, i + 1]);
    }
  }
  return ranges;
}

function wrapCaption(rawText: string): string[] {
  const text = rawText.trim();
  const chars = Array.from(text);
  if (chars.length <= 16) return [text];
  const widths = chars.map(charVisualWidth);
  const prefix = [0];
  for (let i = 0; i < widths.length; i += 1) prefix.push((prefix[i] ?? 0) + (widths[i] ?? 0));
  const totalWidth = prefix[prefix.length - 1] ?? 0;
  const targetWidth = totalWidth * 0.54;
  const maxLineWidth = 17.5;
  const atomicRanges = collectAtomicRanges(text);
  const quoteRanges = collectQuoteRanges(chars);
  let bestCut = -1;
  let bestScore = Infinity;
  for (let cut = 3; cut <= chars.length - 3; cut += 1) {
    const before = chars[cut - 1] ?? "";
    if (NO_LINE_START.test(chars[cut] ?? "") || NO_LINE_END.test(before)) continue;
    const leftWidth = prefix[cut] ?? 0;
    const rightWidth = totalWidth - leftWidth;
    if (leftWidth > maxLineWidth || rightWidth > maxLineWidth) continue;
    let score = Math.abs(leftWidth - targetWidth) * 1.4;
    if (PAUSE_PUNCT.test(before)) score -= 22;
    else if (before === "、") score -= 16;
    else if (/[”」』》]/.test(before)) score -= 12;
    else if (/[“「『《]/.test(chars[cut] ?? "")) score -= 10;
    if (atomicRanges.some(([start, end]) => cut > start && cut < end)) score += 100;
    if (quoteRanges.some(([start, end]) => cut > start && cut < end)) score += 14;
    if (WEAK_TAIL.test(before)) score += 6;
    if (rightWidth < 4) score += 25;
    if (score < bestScore) {
      bestScore = score;
      bestCut = cut;
    }
  }
  if (bestCut === -1) {
    bestCut = Math.ceil(chars.length * 0.54);
    while (bestCut < chars.length - 1 && NO_LINE_START.test(chars[bestCut] ?? "")) bestCut += 1;
    while (bestCut > 1 && NO_LINE_END.test(chars[bestCut - 1] ?? "")) bestCut -= 1;
  }
  return bestCut < chars.length
    ? [chars.slice(0, bestCut).join(""), chars.slice(bestCut).join("")]
    : [text];
}

export function renderCardSvg(card: BilingualCard, index: number, total: number): string {
  const p = readPalette();
  const artwork = card.layers.map(renderLayer).join("");
  const isCover = index === 0;
  const safeTotal = Math.max(1, total);
  const cur = String(index + 1).padStart(2, "0");
  const all = String(safeTotal).padStart(2, "0");
  const barW = Math.round(960 * Math.max(0, Math.min(1, (index + 1) / safeTotal)));
  const accent = computeAccent(card.layers, p.accent);
  const lines = wrapCaption(card.caption);
  const capX = isCover ? 82 : 60;
  const capSize = lines.length > 1 ? 40 : 42;
  const capY = lines.length > 1 ? 1266 : 1294;
  const capText = lines.map((line, i) => `<tspan x="${capX}" dy="${i ? 56 : 0}">${escapeXml(line)}</tspan>`).join("");
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1440" viewBox="0 0 1080 1440">',
    `<desc>${escapeXml(card.caption)}</desc>`,
    `<rect width="1080" height="1440" fill="${p.bg}"/>`,
    isCover
      ? `<rect width="1080" height="12" fill="${accent}"/><rect x="60" y="56" width="46" height="6" rx="3" fill="${accent}"/>`
      : `<line x1="60" y1="92" x2="1020" y2="92" stroke="${p.rule}" stroke-width="1.5"/><line x1="60" y1="92" x2="112" y2="92" stroke="${accent}" stroke-width="3"/>`,
    `<text x="1020" y="70" text-anchor="end" font-family="Helvetica,Arial,sans-serif" font-size="24" letter-spacing="2"><tspan font-weight="700" fill="${accent}">${cur}</tspan><tspan fill="${p.muted}"> / ${all}</tspan></text>`,
    `${isCover ? `<rect x="60" y="106" width="8" height="72" rx="4" fill="${accent}"/>` : ""}<text x="${isCover ? 86 : 60}" y="${isCover ? 168 : 174}" font-family="${CARD_FONT}" font-size="${isCover ? 74 : 62}" font-weight="700" letter-spacing="${isCover ? 2 : 1.5}" fill="${p.ink}">${escapeXml(card.title)}</text>`,
    `<svg x="60" y="220" width="960" height="960" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid meet">${artwork}</svg>`,
    `<rect x="59" y="219" width="962" height="962" fill="none" stroke="${isCover ? accent : p.line}" stroke-opacity="${isCover ? "0.42" : "1"}" stroke-width="${isCover ? "2" : "1.5"}"/>`,
    `${isCover ? `<rect x="60" y="${lines.length > 1 ? 1232 : 1258}" width="4" height="${lines.length > 1 ? 96 : 40}" rx="2" fill="${accent}" fill-opacity="0.78"/>` : ""}<text x="${capX}" y="${capY}" font-family="${CARD_FONT}" font-size="${capSize}" font-weight="${isCover ? 600 : 500}" letter-spacing="1" fill="${p.caption}">${capText}</text>`,
    `<rect x="60" y="1384" width="960" height="4" rx="2" fill="${p.progress}"/><rect x="60" y="1384" width="${barW}" height="4" rx="2" fill="${accent}"/></svg>`,
  ].join("");
}

export function cardDataUrl(svg: string): string {
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

export async function renderCardFrames(cards: BilingualCard[]): Promise<Uint8Array[]> {
  const frames: Uint8Array[] = [];
  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i];
    if (!card) continue;
    const image = new Image();
    image.src = cardDataUrl(renderCardSvg(card, i, cards.length));
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1440;
    const context = canvas.getContext("2d");
    if (!context) throw Error("无法绘制视频画面。");
    context.drawImage(image, 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => (value ? resolve(value) : reject(Error("画面导出失败。"))), "image/png");
    });
    frames.push(new Uint8Array(await blob.arrayBuffer()));
  }
  return frames;
}
