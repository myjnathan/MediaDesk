export type Scene = { title: string; caption: string; layers: (number | string)[][] };

type Layer = (string | number)[];
type Range = [number, number];

const HEX = /^#[0-9a-fA-F]{6}$/;
const CJK = /[㐀-鿿]/;
const FONT = "'PingFang SC','Hiragino Sans GB','Microsoft YaHei','Noto Sans CJK SC','Source Han Sans SC',sans-serif";

function fail(message: string): never {
  throw new Error(message);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function checkCoord(value: unknown): number {
  if (!isFiniteNumber(value) || value < 0 || value > 1000) {
    fail("coordinate must be a finite number between 0 and 1000");
  }
  return value;
}

function checkColor(value: unknown): string {
  if (typeof value !== "string" || !HEX.test(value)) {
    fail("color must be a 6-digit hex value with #");
  }
  return value;
}

function requireText(value: unknown, min: number, max: number, label: string): string {
  if (typeof value !== "string") throw new Error(label + " must be a string");
  const text = value.trim();
  if ([...text].some(c => c.codePointAt(0)! < 32 || [127, 8232, 8233].includes(c.codePointAt(0)!))) fail(label + " must be single line");
  if (!text.trim()) fail(label + " must not be blank");
  const length = Array.from(text).length;
  if (length < min || length > max) {
    fail(label + " length must be " + min + " to " + max);
  }
  if (!CJK.test(text)) fail(label + " must contain Chinese characters");
  return text;
}

function validateLayer(layer: unknown): Layer {
  if (!Array.isArray(layer)) fail("layer must be an array");
  const tag = layer[0];

  if (tag === "r") {
    if (layer.length !== 6) fail("rectangle layer requires 6 items");
    checkColor(layer[1]);
    const x = checkCoord(layer[2]);
    const y = checkCoord(layer[3]);
    const w = checkCoord(layer[4]);
    const h = checkCoord(layer[5]);
    if (!(w > 0 && h > 0)) fail("rectangle width and height must be positive");
    if (x + w > 1000 || y + h > 1000) fail("rectangle exceeds canvas bounds");
    return layer as Layer;
  }

  if (tag === "c") {
    if (layer.length !== 5) fail("circle layer requires 5 items");
    checkColor(layer[1]);
    const cx = checkCoord(layer[2]);
    const cy = checkCoord(layer[3]);
    const r = checkCoord(layer[4]);
    if (!(r > 0)) fail("circle radius must be positive");
    if (cx - r < 0 || cx + r > 1000 || cy - r < 0 || cy + r > 1000) {
      fail("circle exceeds canvas bounds");
    }
    return layer as Layer;
  }

  if (tag === "p") {
    if (layer.length > 66 || layer.length < 8 || (layer.length - 2) % 2 !== 0) {
      fail("polygon layer requires at least 3 coordinate pairs");
    }
    checkColor(layer[1]);
    let area = 0;
    for (let i = 2; i < layer.length; i += 2) {
      const j = i + 2 === layer.length ? 2 : i + 2;
      area += checkCoord(layer[i]) * checkCoord(layer[j + 1]) - checkCoord(layer[i + 1]) * checkCoord(layer[j]);
    }
    if (!area) fail("degenerate polygon");
    return layer as Layer;
  }

  if (tag === "l") {
    if (layer.length !== 8) fail("line layer requires 8 items");
    checkColor(layer[1]);
    checkCoord(layer[2]);
    checkCoord(layer[3]);
    checkCoord(layer[4]);
    checkCoord(layer[5]);
    if (layer[2] === layer[4] && layer[3] === layer[5]) fail("zero-length line");
    if ((layer[6] as number) > 80 || (layer[7] as number) > 1000 || ((layer[7] as number) > 0 && (layer[7] as number) < 2)) fail("line style outside limits");
    if (!isFiniteNumber(layer[6]) || layer[6] <= 0) {
      fail("line width must be positive");
    }
    if (!isFiniteNumber(layer[7]) || layer[7] < 0) {
      fail("line dash gap must be non-negative");
    }
    return layer as Layer;
  }

  fail("unsupported layer type");
}

function formatNumber(value: unknown): string {
  return Object.is(value, -0) ? "0" : String(value);
}

function escapeXml(value: unknown): string {
  return String(value).replace(/[&<>"']/g, function (ch) {
    if (ch === "&") return "&amp;";
    if (ch === "<") return "&lt;";
    if (ch === ">") return "&gt;";
    if (ch === '"') return "&quot;";
    return "&apos;";
  });
}

function renderLayer(layer: Layer): string {
  const tag = layer[0];

  if (tag === "r") {
    return '<rect x="' + formatNumber(layer[2]) + '" y="' + formatNumber(layer[3]) +
      '" width="' + formatNumber(layer[4]) + '" height="' + formatNumber(layer[5]) +
      '" fill="' + layer[1] + '"/>';
  }

  if (tag === "c") {
    return '<circle cx="' + formatNumber(layer[2]) + '" cy="' + formatNumber(layer[3]) +
      '" r="' + formatNumber(layer[4]) + '" fill="' + layer[1] + '"/>';
  }

  if (tag === "p") {
    const points: string[] = [];
    for (let i = 2; i < layer.length; i += 2) {
      points.push(formatNumber(layer[i]) + "," + formatNumber(layer[i + 1]));
    }
    return '<polygon points="' + points.join(" ") + '" fill="' + layer[1] + '"/>';
  }

  const dash = (layer[7] as number) > 0
    ? ' stroke-dasharray="' + formatNumber(layer[7]) + " " + formatNumber(layer[7]) + '"'
    : "";
  return '<line x1="' + formatNumber(layer[2]) + '" y1="' + formatNumber(layer[3]) +
    '" x2="' + formatNumber(layer[4]) + '" y2="' + formatNumber(layer[5]) +
    '" stroke="' + layer[1] + '" stroke-width="' + formatNumber(layer[6]) +
    '" stroke-linecap="round"' + dash + "/>";
}

const NO_LINE_START = /^[，。、；：！？）》】」』”’…—·.,;:!?)\]}]$/;
const NO_LINE_END = /^[（《【「『“‘([{]$/;
const PAUSE_PUNCT = /^[，；：！？。]$/;
const WEAK_TAIL = /^[和的与及或但而在把被给向从到以用这那最]$/;
const ATOMIC_PATTERNS = [
  /\d{4}年\d{1,2}月\d{1,2}日|\d{1,2}月\d{1,2}日|\d{4}年\d{1,2}月|\d{4}年|\d{1,2}月|\d{1,2}日|\d{1,2}:\d{2}/g,
  /\d+(?:\.\d+)?(?:rem|kHz|MHz|GHz|px|em|ms|cm|mm|km|kg|MB|GB|KB|Hz|小时|分钟|厘米|毫米|公里|千克|%|°|℃|s|m|g|[度字张页条个次倍天时分秒米克元万亿])?/g,
  /[A-Za-z][A-Za-z0-9._-]*/g,
];
const QUOTE_PAIRS = [
  ["“", "”"],
  ["「", "」"],
  ["『", "』"],
  ["《", "》"],
];

function charVisualWidth(ch: string): number {
  return ch.codePointAt(0)! <= 0x7f ? 0.58 : 1;
}

function collectAtomicRanges(text: string): Range[] {
  const ranges: Range[] = [];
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

function collectQuoteRanges(chars: string[]): Range[] {
  const ranges: Range[] = [];
  for (const [open, close] of QUOTE_PAIRS) {
    const stack: number[] = [];
    for (let i = 0; i < chars.length; i += 1) {
      if (chars[i] === open) stack.push(i);
      else if (chars[i] === close && stack.length > 0) {
        ranges.push([stack.pop()!, i + 1]);
      }
    }
  }
  return ranges;
}

function wrapCaption(rawText: unknown): string[] {
  const text = String(rawText || "").trim();
  const chars = Array.from(text);
  if (chars.length <= 16) return [text];

  const widths = chars.map(charVisualWidth);
  const prefix = [0];
  for (let i = 0; i < widths.length; i += 1) prefix.push(prefix[i]! + widths[i]!);
  const totalWidth = prefix[prefix.length - 1]!;
  const targetWidth = totalWidth * 0.54;
  const maxLineWidth = 17.5;
  const atomicRanges = collectAtomicRanges(text);
  const quoteRanges = collectQuoteRanges(chars);

  let bestCut = -1;
  let bestScore = Infinity;

  for (let cut = 3; cut <= chars.length - 3; cut += 1) {
    if (NO_LINE_START.test(chars[cut]!) || NO_LINE_END.test(chars[cut - 1]!)) continue;
    const leftWidth = prefix[cut]!;
    const rightWidth = totalWidth - leftWidth;
    if (leftWidth > maxLineWidth || rightWidth > maxLineWidth) continue;

    let score = Math.abs(leftWidth - targetWidth) * 1.4;
    if (PAUSE_PUNCT.test(chars[cut - 1]!)) score -= 22;
    else if (chars[cut - 1] === "、") score -= 16;
    else if (/[”」』》]/.test(chars[cut - 1]!)) score -= 12;
    else if (/[“「『《]/.test(chars[cut]!)) score -= 10;

    if (atomicRanges.some(([start, end]) => cut > start && cut < end)) score += 100;
    if (quoteRanges.some(([start, end]) => cut > start && cut < end)) score += 14;
    if (WEAK_TAIL.test(chars[cut - 1]!)) score += 6;
    if (rightWidth < 4) score += 25;

    if (score < bestScore) {
      bestScore = score;
      bestCut = cut;
    }
  }

  if (bestCut === -1) {
    bestCut = Math.ceil(chars.length * 0.54);
    while (bestCut < chars.length - 1 && NO_LINE_START.test(chars[bestCut]!)) bestCut += 1;
    while (bestCut > 1 && NO_LINE_END.test(chars[bestCut - 1]!)) bestCut -= 1;
  }

  return bestCut < chars.length
    ? [chars.slice(0, bestCut).join(""), chars.slice(bestCut).join("")]
    : [text];
}

function renderPage(page: Scene, index: number, total: number): string {
  const artwork = page.layers.map(renderLayer).join("");
  const isCover = index === 0, safeTotal = Math.max(1, total);
  const cur = String(index + 1).padStart(2, "0"), all = String(safeTotal).padStart(2, "0");
  const barW = Math.round(960 * Math.max(0, Math.min(1, (index + 1) / safeTotal)));
  const palette: Record<string, number> = {};
  for (const raw of artwork.match(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi) || []) {
    const h = raw.length === 4 ? "#" + raw[1]! + raw[1]! + raw[2]! + raw[2]! + raw[3]! + raw[3]! : raw.toLowerCase();
    const r = parseInt(h.slice(1, 3), 16), g = parseInt(h.slice(3, 5), 16), b = parseInt(h.slice(5, 7), 16);
    const ch = Math.max(r, g, b) - Math.min(r, g, b), l = 0.299 * r + 0.587 * g + 0.114 * b;
    if (ch >= 24 && l >= 25 && l <= 225) palette[h] = (palette[h] || 0) + 1 + ch / 255;
  }
  const topHex = Object.keys(palette).sort((a, b) => palette[b]! - palette[a]!)[0] || "#5a5143";
  const rgb = [1, 3, 5].map((i) => parseInt(topHex.slice(i, i + 2), 16));
  const lum = 0.299 * rgb[0]! + 0.587 * rgb[1]! + 0.114 * rgb[2]!;
  const scale = lum > 155 ? 145 / lum : 1;
  const accent = "#" + rgb.map((v) => Math.round(v * scale).toString(16).padStart(2, "0")).join("");
  const lines = wrapCaption(page.caption);
  const capX = isCover ? 82 : 60, capSize = lines.length > 1 ? 40 : 42, capY = lines.length > 1 ? 1266 : 1294;
  const capText = lines.map((line, i) => '<tspan x="' + capX + '" dy="' + (i ? 56 : 0) + '">' + escapeXml(line) + "</tspan>").join("");
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1440" viewBox="0 0 1080 1440">',
    '<desc>'+escapeXml(page.caption)+'</desc>',
    '<rect width="1080" height="1440" fill="#f7f4ec"/>',
    isCover ? '<rect width="1080" height="12" fill="' + accent + '"/><rect x="60" y="56" width="46" height="6" rx="3" fill="' + accent + '"/>' : '<line x1="60" y1="92" x2="1020" y2="92" stroke="#ddd6c7" stroke-width="1.5"/><line x1="60" y1="92" x2="112" y2="92" stroke="' + accent + '" stroke-width="3"/>',
    '<text x="1020" y="70" text-anchor="end" font-family="Helvetica,Arial,sans-serif" font-size="24" letter-spacing="2"><tspan font-weight="700" fill="' + accent + '">' + cur + '</tspan><tspan fill="#948b7d"> / ' + all + "</tspan></text>",
    (isCover ? '<rect x="60" y="106" width="8" height="72" rx="4" fill="' + accent + '"/>' : "") + '<text x="' + (isCover ? 86 : 60) + '" y="' + (isCover ? 168 : 174) + '" font-family="' + FONT + '" font-size="' + (isCover ? 74 : 62) + '" font-weight="700" letter-spacing="' + (isCover ? 2 : 1.5) + '" fill="#1d1a16">' + escapeXml(page.title || "") + "</text>",
    '<svg x="60" y="220" width="960" height="960" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid meet">' + artwork + "</svg>",
    '<rect x="59" y="219" width="962" height="962" fill="none" stroke="' + (isCover ? accent : "#d8d0c1") + '" stroke-opacity="' + (isCover ? "0.42" : "1") + '" stroke-width="' + (isCover ? "2" : "1.5") + '"/>',
    (isCover ? '<rect x="60" y="' + (lines.length > 1 ? 1232 : 1258) + '" width="4" height="' + (lines.length > 1 ? 96 : 40) + '" rx="2" fill="' + accent + '" fill-opacity="0.78"/>' : "") + '<text x="' + capX + '" y="' + capY + '" font-family="' + FONT + '" font-size="' + capSize + '" font-weight="' + (isCover ? 600 : 500) + '" letter-spacing="1" fill="#2b2620">' + capText + "</text>",
    '<rect x="60" y="1384" width="960" height="4" rx="2" fill="#e2dacb"/><rect x="60" y="1384" width="' + barW + '" height="4" rx="2" fill="' + accent + '"/></svg>'
  ].join("");
}

export function renderLesson(pages: Scene[]): string[] {
  if (!Array.isArray(pages) || pages.length !== 4) {
    fail("pages must be an array with exactly 4 items");
  }

  const normalized: Scene[] = [];
  const signatures = new Set<string>();
  let totalTextLength = 0;

  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i];
    if (page === null || typeof page !== "object" || Array.isArray(page)) {
      fail("each page must be an object");
    }

    const title = requireText(page.title, 2, 11, "title");
    const caption = requireText(page.caption, 8, 23, "caption");
    totalTextLength += Array.from(caption).length;
    if (totalTextLength > 180) fail("total text length must not exceed 180");

    if (!Array.isArray(page.layers)) fail("layers must be an array");
    if (page.layers.length < 6 || page.layers.length > 18) {
      fail("layers must contain 6 to 18 items");
    }

    const layers = page.layers.map(validateLayer);
    const first = layers[0]!;
    if (!(first[0] === "r" && first[2] === 0 && first[3] === 0 && first[4] === 1000 && first[5] === 1000)) {
      fail("first layer must be a rectangle filling the full canvas");
    }

    const background = layers.findLastIndex(l => l[0] === "r" && l[2] === 0 && l[3] === 0 && l[4] === 1000 && l[5] === 1000);
    const visible = layers.slice(background);
    if (visible.every(l => String(l[1]).toLowerCase() === String(visible[0]![1]).toLowerCase())) fail("blank canvas");
    const signature = JSON.stringify(visible).toLowerCase();
    if (signatures.has(signature)) fail("each page image must be distinct");
    signatures.add(signature);

    normalized.push({ title: title, caption: caption, layers: layers });
  }

  return normalized.map(function (page, index) {
    return renderPage(page, index, normalized.length);
  });
}
