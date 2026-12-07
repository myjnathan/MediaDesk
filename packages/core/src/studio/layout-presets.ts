export type LayoutPresetId = "weekly" | "minimal" | "magazine" | "journal" | "checklist";

export const LAYOUT_PRESET_IDS: readonly LayoutPresetId[] = [
  "weekly",
  "minimal",
  "magazine",
  "journal",
  "checklist",
];

export type PresetDividerKind = "rule" | "numbered";

export interface LayoutPreset {
  id: LayoutPresetId;
  label: string;
  description: string;
  title: string;
  heading: string;
  paragraph: string;
  quote: string;
  listItem: string;
  unorderedList: string;
  orderedList: string;
  code: string;
  divider: string;
  dividerKind: PresetDividerKind;
}

const PARAGRAPH = "color:@fg;font-size:16px;";
const LIST_ITEM = "color:@fg;font-size:16px;line-height:1.7;margin:4px 0;";
const CODE_BLOCK =
  "margin:16px 0;padding:14px 16px;background:@code;color:@fg;font-size:13px;line-height:1.5;overflow-x:auto;";

export const LAYOUT_PRESETS: readonly LayoutPreset[] = [
  {
    id: "weekly",
    label: "周刊",
    description: "蓝色细线分节，适合专栏周刊与周报。",
    title: "color:@title;font-size:24px;line-height:1.35;margin:0 0 18px;font-weight:700;",
    heading:
      "color:@fg;font-size:19px;line-height:1.4;margin:28px 0 12px;font-weight:600;border-bottom:2px solid @accent;padding-bottom:6px;",
    paragraph: PARAGRAPH,
    quote:
      "margin:18px 0;padding:12px 16px;border-left:3px solid @accent;background:@quote;color:@muted;font-size:15px;line-height:1.7;",
    listItem: LIST_ITEM,
    unorderedList: "margin:0 0 16px;padding-left:24px;list-style-type:disc;",
    orderedList: "margin:0 0 16px;padding-left:24px;list-style-type:decimal;",
    code: CODE_BLOCK,
    divider: "border:none;border-top:2px solid @accent;margin:26px 0;",
    dividerKind: "rule",
  },
  {
    id: "minimal",
    label: "极简",
    description: "沿用 MediaDesk 默认排版，只保留一种强调色。",
    title: "color:@title;font-size:24px;line-height:1.35;margin:0 0 20px;font-weight:700;",
    heading: "color:@accent;font-size:19px;line-height:1.4;margin:26px 0 12px;font-weight:600;",
    paragraph: PARAGRAPH,
    quote:
      "margin:18px 0;padding:12px 16px;border-left:3px solid @accent;background:@quote;color:@muted;font-size:15px;line-height:1.7;",
    listItem: LIST_ITEM,
    unorderedList: "margin:0 0 16px;padding-left:24px;",
    orderedList: "margin:0 0 16px;padding-left:24px;",
    code: CODE_BLOCK,
    divider: "border:none;border-top:1px solid @rule;margin:22px 0;",
    dividerKind: "rule",
  },
  {
    id: "magazine",
    label: "杂志",
    description: "强调条标题与编号分隔线，适合深度长文。",
    title: "color:@title;font-size:26px;line-height:1.3;margin:0 0 22px;font-weight:800;",
    heading:
      "color:@accent;font-size:20px;line-height:1.4;margin:28px 0 14px;font-weight:700;border-left:4px solid @accent;padding-left:10px;",
    paragraph: PARAGRAPH,
    quote: "margin:20px 0;padding:14px 18px;background:@quote;color:@fg;font-size:15px;line-height:1.8;",
    listItem: LIST_ITEM,
    unorderedList: "margin:0 0 16px;padding-left:24px;list-style-type:square;",
    orderedList: "margin:0 0 16px;padding-left:24px;list-style-type:decimal;",
    code: CODE_BLOCK,
    divider: "border:none;border-top:1px solid @rule;margin:26px 0;",
    dividerKind: "numbered",
  },
  {
    id: "journal",
    label: "手记",
    description: "虚线小标题与手记式引用，适合随笔记录。",
    title: "color:@title;font-size:23px;line-height:1.4;margin:0 0 18px;font-weight:600;",
    heading:
      "color:@title;font-size:19px;line-height:1.45;margin:26px 0 12px;font-weight:600;border-bottom:1px dashed @rule;padding-bottom:4px;",
    paragraph: PARAGRAPH,
    quote:
      "margin:18px 0;padding:12px 16px;border-left:3px solid @rule;background:@quote;color:@muted;font-size:15px;font-style:italic;line-height:1.8;",
    listItem: LIST_ITEM,
    unorderedList: "margin:0 0 16px;padding-left:24px;list-style-type:circle;",
    orderedList: "margin:0 0 16px;padding-left:24px;list-style-type:decimal;",
    code: CODE_BLOCK,
    divider: "border:none;border-top:1px dotted @rule;margin:24px 0;",
    dividerKind: "rule",
  },
  {
    id: "checklist",
    label: "清单",
    description: "紧凑标题与双向分隔线，适合清单与要点。",
    title: "color:@title;font-size:22px;line-height:1.35;margin:0 0 16px;font-weight:700;",
    heading:
      "color:@fg;font-size:18px;line-height:1.4;margin:24px 0 10px;font-weight:600;letter-spacing:0.04em;",
    paragraph: "color:@fg;font-size:15px;",
    quote:
      "margin:16px 0;padding:12px 16px;border-left:3px solid @accent;background:@quote;color:@muted;font-size:14px;line-height:1.7;",
    listItem: "color:@fg;font-size:15px;line-height:1.7;margin:4px 0;",
    unorderedList: "margin:0 0 14px;padding-left:22px;list-style-type:square;",
    orderedList: "margin:0 0 14px;padding-left:22px;list-style-type:decimal;",
    code: "margin:14px 0;padding:12px 14px;background:@code;color:@fg;font-size:13px;line-height:1.5;overflow-x:auto;",
    divider: "border:none;border-top:3px double @rule;margin:24px 0;",
    dividerKind: "rule",
  },
];

export const DEFAULT_PRESET_ID: LayoutPresetId = "minimal";

const PRESET_BY_ID = new Map<LayoutPresetId, LayoutPreset>(
  LAYOUT_PRESETS.map((preset) => [preset.id, preset]),
);

export function isLayoutPresetId(value: unknown): value is LayoutPresetId {
  return typeof value === "string" && onlyPresetIds().has(value);
}

let presetIdSet: Set<string> | null = null;

function onlyPresetIds(): Set<string> {
  if (presetIdSet === null) presetIdSet = new Set<string>(LAYOUT_PRESET_IDS);
  return presetIdSet;
}

export function resolveLayoutPreset(id?: LayoutPresetId): LayoutPreset {
  const selected = id === undefined ? undefined : PRESET_BY_ID.get(id);
  const fallback = PRESET_BY_ID.get(DEFAULT_PRESET_ID);
  const preset = selected ?? fallback;
  if (!preset) throw new Error("layout preset registry is empty");
  return preset;
}

export interface LayoutSettings {
  /** 行距，无单位倍数。 */
  lineHeight: number;
  /** 字距，像素。 */
  letterSpacing: number;
  /** 段距，像素。 */
  paragraphSpacing: number;
  /** 首行缩进，em。 */
  firstLineIndent: number;
  /** 两侧留白，像素。 */
  sidePadding: number;
  /** 两端对齐。 */
  justify: boolean;
}

export const LAYOUT_BOUNDS = {
  lineHeight: { min: 1.2, max: 2.8 },
  letterSpacing: { min: 0, max: 4 },
  paragraphSpacing: { min: 0, max: 48 },
  firstLineIndent: { min: 0, max: 4 },
  sidePadding: { min: 0, max: 48 },
} as const;

export const DEFAULT_LAYOUT_SETTINGS: LayoutSettings = {
  lineHeight: 1.75,
  letterSpacing: 0,
  paragraphSpacing: 16,
  firstLineIndent: 0,
  sidePadding: 0,
  justify: false,
};

export type LayoutSettingsResult =
  | { ok: true; settings: LayoutSettings }
  | { ok: false; code: "INVALID_LAYOUT_SETTINGS"; field: string; message: string };

export function normalizeLayoutSettings(raw: unknown): LayoutSettingsResult {
  if (raw === undefined || raw === null) {
    return { ok: true, settings: { ...DEFAULT_LAYOUT_SETTINGS } };
  }
  if (!isRecord(raw)) return invalid("layout", "排版参数必须是对象");

  const settings: LayoutSettings = { ...DEFAULT_LAYOUT_SETTINGS };

  const lineHeight = readNumber(raw.lineHeight, settings.lineHeight);
  if (lineHeight === null) return invalid("lineHeight", "行距必须是数字");
  settings.lineHeight = clamp(lineHeight, LAYOUT_BOUNDS.lineHeight);

  const letterSpacing = readDimension(raw.letterSpacing, settings.letterSpacing, "px");
  if (letterSpacing === null) return invalid("letterSpacing", "字距必须是数字或像素值");
  settings.letterSpacing = clamp(letterSpacing, LAYOUT_BOUNDS.letterSpacing);

  const paragraphSpacing = readDimension(raw.paragraphSpacing, settings.paragraphSpacing, "px");
  if (paragraphSpacing === null) return invalid("paragraphSpacing", "段距必须是数字或像素值");
  settings.paragraphSpacing = clamp(paragraphSpacing, LAYOUT_BOUNDS.paragraphSpacing);

  const firstLineIndent = readDimension(raw.firstLineIndent, settings.firstLineIndent, "em");
  if (firstLineIndent === null) return invalid("firstLineIndent", "首行缩进必须是数字或 em 值");
  settings.firstLineIndent = clamp(firstLineIndent, LAYOUT_BOUNDS.firstLineIndent);

  const sidePadding = readDimension(raw.sidePadding, settings.sidePadding, "px");
  if (sidePadding === null) return invalid("sidePadding", "两侧留白必须是数字或像素值");
  settings.sidePadding = clamp(sidePadding, LAYOUT_BOUNDS.sidePadding);

  if (raw.justify !== undefined) {
    if (typeof raw.justify !== "boolean") return invalid("justify", "两端对齐必须是布尔值");
    settings.justify = raw.justify;
  }

  return { ok: true, settings };
}

function invalid(field: string, message: string): LayoutSettingsResult {
  return { ok: false, code: "INVALID_LAYOUT_SETTINGS", field, message };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readNumber(value: unknown, fallback: number): number | null {
  if (value === undefined) return fallback;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && /^\s*-?\d+(?:\.\d+)?\s*$/.test(value)) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function readDimension(value: unknown, fallback: number, unit: "px" | "em"): number | null {
  if (value === undefined) return fallback;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*(px|em)?\s*$/.exec(value);
  if (!match) return null;
  if (match[2] !== undefined && match[2] !== unit) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : null;
}

function clamp(value: number, bounds: { readonly min: number; readonly max: number }): number {
  return Math.min(bounds.max, Math.max(bounds.min, value));
}
