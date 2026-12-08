// On-device 智能配图 (smart illustration suggestions). Parses a draft into
// sections with the existing outline parser, tokenizes CJK headings/body and
// the local material library's tags/alt text/file names/folders, then ranks
// assets per section by keyword overlap and platform aspect fit, explaining
// each pick and penalizing repeats.
//
// Everything here is pure and deterministic: identical input always yields the
// same ordering, and nothing reads the clock, the network or the DOM. Applying
// a plan rewrites only local markdown; it never schedules, pushes or publishes.
import { assetRef, escapeAltText } from "../media/markdown.ts";
import { parseOutline } from "./outline.ts";

export type IllustrationTarget = "wechat-body" | "xhs" | "wechat-cover";

const ILLUSTRATION_TARGETS: readonly IllustrationTarget[] = [
  "wechat-body",
  "xhs",
  "wechat-cover",
];

const ILLUSTRATION_LIMIT_MIN = 1;
const ILLUSTRATION_LIMIT_MAX = 20;
const ILLUSTRATION_DEFAULT_LIMIT = 5;
const ILLUSTRATION_ALTERNATIVES = 3;

const REPEAT_PENALTY = 1_000_000;

// The asset metadata the ranker reads. It mirrors the fields the EXP-006 local
// library already exposes, so callers pass MediaAssetView records directly.
export interface IllustrationAsset {
  id: string;
  alt: string;
  fileName: string;
  folder: string;
  tags: readonly string[];
  width: number;
  height: number;
}

export interface IllustrationSection {
  index: number;
  level: number;
  heading: string;
  sectionStart: number;
  sectionEnd: number;
}

export interface IllustrationPick {
  assetId: string;
  alt: string;
  reason: string;
  matchedTerms: string[];
  score: number;
}

export interface IllustrationSuggestion {
  sectionIndex: number;
  heading: string;
  sectionStart: number;
  sectionEnd: number;
  picks: IllustrationPick[];
}

export interface IllustrationPlan {
  target: IllustrationTarget;
  limit: number;
  allowRepeat: boolean;
  sections: IllustrationSection[];
  suggestions: IllustrationSuggestion[];
}

export interface SuggestIllustrationsInput {
  markdown: string;
  assets: readonly IllustrationAsset[];
  target: IllustrationTarget;
  limit?: number;
  allowRepeat?: boolean;
}

export interface IllustrationInsertion {
  sectionIndex: number;
  assetId: string;
  alt: string;
}

export interface IllustrationApplyOptions {
  allowRepeat?: boolean;
  knownAssetIds?: ReadonlySet<string>;
}

export interface IllustrationApplyResult {
  markdown: string;
  inserted: number;
}

export type IllustrationErrorCode = "INVALID_ASSET" | "INVALID_PAYLOAD";

export class IllustrationError extends Error {
  readonly code: IllustrationErrorCode;

  constructor(code: IllustrationErrorCode, message: string) {
    super(`IllustrationError: ${code}: ${message}`);
    this.name = "IllustrationError";
    this.code = code;
  }
}

export function isIllustrationTarget(value: unknown): value is IllustrationTarget {
  return typeof value === "string" && (ILLUSTRATION_TARGETS as readonly string[]).includes(value);
}

export function clampIllustrationLimit(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return ILLUSTRATION_DEFAULT_LIMIT;
  return Math.min(ILLUSTRATION_LIMIT_MAX, Math.max(ILLUSTRATION_LIMIT_MIN, Math.floor(value)));
}

const LATIN_WORD = /[a-z0-9]+/g;
const CJK_RUN = /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]+/g;

// Tokens are Latin/digit words (two or more) plus CJK bigrams (a lone CJK
// glyph becomes a single token), which is enough to match a tag like 咖啡
// inside the heading 咖啡豆的产地 without a dictionary.
function tokenize(text: string): Set<string> {
  const tokens = new Set<string>();
  const normalized = text.normalize("NFC").toLowerCase();
  for (const match of normalized.matchAll(LATIN_WORD)) {
    const word = match[0]!;
    if (word.length >= 2) tokens.add(word);
  }
  for (const match of normalized.matchAll(CJK_RUN)) {
    const run = match[0]!;
    if (run.length === 1) {
      tokens.add(run);
      continue;
    }
    for (let i = 0; i + 1 < run.length; i += 1) tokens.add(run.slice(i, i + 2));
  }
  return tokens;
}

function sharedTerms(a: ReadonlySet<string>, b: ReadonlySet<string>): string[] {
  const shared: string[] = [];
  for (const term of a) if (b.has(term)) shared.push(term);
  shared.sort();
  return shared;
}

function assetText(asset: IllustrationAsset): string {
  return [asset.fileName, asset.alt, asset.folder, ...asset.tags].join(" ");
}

function aspectFit(asset: IllustrationAsset, target: IllustrationTarget): number {
  const aspect = asset.width > 0 && asset.height > 0 ? asset.width / asset.height : 1;
  if (target === "wechat-cover") {
    // Prefer a wide banner: monotonic up to a plateau, with a bonus once the
    // asset reaches the 2.35:1 WeChat cover minimum.
    return Math.min(aspect, 3.2) / 3.2 + (aspect >= 2.35 ? 0.5 : 0);
  }
  const preferred = target === "xhs" ? 3 / 4 : 16 / 9;
  return 1 / (1 + Math.abs(Math.log(aspect / preferred)));
}

function roundScore(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function buildReason(matched: readonly string[], target: IllustrationTarget): string {
  if (matched.length > 0) return `匹配关键词「${matched.slice(0, 3).join("、")}」`;
  return target === "wechat-cover" ? "封面横幅画幅" : "平台画幅匹配";
}

function sectionsOf(markdown: string): IllustrationSection[] {
  const outline = parseOutline(markdown);
  if (outline.headings.length === 0) {
    return [{ index: 0, level: 0, heading: "", sectionStart: 0, sectionEnd: markdown.length }];
  }
  return outline.headings.map((heading) => ({
    index: heading.index,
    level: heading.level,
    heading: heading.text,
    sectionStart: heading.sectionStart,
    sectionEnd: heading.sectionEnd,
  }));
}

export function suggestIllustrations(input: SuggestIllustrationsInput): IllustrationPlan {
  const { markdown, assets, target } = input;
  if (!isIllustrationTarget(target)) {
    throw new IllustrationError("INVALID_PAYLOAD", "unknown illustration target");
  }
  const allowRepeat = input.allowRepeat ?? true;
  const limit = clampIllustrationLimit(input.limit);
  const sections = sectionsOf(markdown);
  const sectionTokens = sections.map((section) =>
    tokenize(markdown.slice(section.sectionStart, section.sectionEnd)),
  );
  const assetTokens = assets.map((asset) => tokenize(assetText(asset)));
  const used = new Map<string, number>();
  const suggestions: IllustrationSuggestion[] = [];

  for (let i = 0; i < sections.length && suggestions.length < limit; i += 1) {
    if (assets.length === 0) break;
    const section = sections[i]!;
    const tokens = sectionTokens[i]!;
    const ranked = assets
      .map((asset, assetIndex) => {
        const matched = sharedTerms(tokens, assetTokens[assetIndex]!);
        const base = matched.length * 1000 + aspectFit(asset, target) * 10;
        const penalty = allowRepeat ? 0 : (used.get(asset.id) ?? 0) * REPEAT_PENALTY;
        return {
          assetId: asset.id,
          alt: asset.alt,
          reason: buildReason(matched, target),
          matchedTerms: matched,
          score: roundScore(base - penalty),
        };
      })
      .sort((a, b) => b.score - a.score || a.assetId.localeCompare(b.assetId));
    const primary = ranked[0]!;
    used.set(primary.assetId, (used.get(primary.assetId) ?? 0) + 1);
    suggestions.push({
      sectionIndex: section.index,
      heading: section.heading,
      sectionStart: section.sectionStart,
      sectionEnd: section.sectionEnd,
      picks: ranked.slice(0, ILLUSTRATION_ALTERNATIVES + 1),
    });
  }

  return { target, limit, allowRepeat, sections, suggestions };
}

function imageLine(assetId: string, alt: string): string {
  return `![${escapeAltText(alt)}](${assetRef(assetId)})`;
}

// Insert the image as its own line without disturbing any existing line's
// bytes: a separating newline is added only where one is missing.
function spliceImageLine(markdown: string, offset: number, line: string): string {
  const before = markdown.slice(0, offset);
  const after = markdown.slice(offset);
  const lead = before.length === 0 || before.endsWith("\n") ? "" : "\n";
  const trail = after.length === 0 || after.startsWith("\n") ? "" : "\n";
  return `${before}${lead}${line}${trail}${after}`;
}

export function applyIllustrations(
  markdown: string,
  insertions: readonly IllustrationInsertion[],
  options: IllustrationApplyOptions = {},
): IllustrationApplyResult {
  const { allowRepeat = true, knownAssetIds } = options;
  const sections = sectionsOf(markdown);
  const ordered = [...insertions].sort(
    (a, b) => a.sectionIndex - b.sectionIndex || a.assetId.localeCompare(b.assetId),
  );
  const seen = new Set<string>();
  const splices: Array<{ offset: number; line: string }> = [];

  for (const insertion of ordered) {
    if (typeof insertion.assetId !== "string" || insertion.assetId.length === 0) {
      throw new IllustrationError("INVALID_ASSET", "asset id is required");
    }
    if (knownAssetIds && !knownAssetIds.has(insertion.assetId)) {
      throw new IllustrationError("INVALID_ASSET", `asset ${insertion.assetId} does not exist`);
    }
    if (
      !Number.isInteger(insertion.sectionIndex) ||
      insertion.sectionIndex < 0 ||
      insertion.sectionIndex >= sections.length
    ) {
      throw new IllustrationError(
        "INVALID_PAYLOAD",
        `section index ${insertion.sectionIndex} is out of range`,
      );
    }
    if (!allowRepeat) {
      if (seen.has(insertion.assetId)) continue;
      seen.add(insertion.assetId);
    }
    const section = sections[insertion.sectionIndex]!;
    splices.push({ offset: section.sectionEnd, line: imageLine(insertion.assetId, insertion.alt) });
  }

  // Splice from the end so earlier offsets stay valid.
  splices.sort((a, b) => b.offset - a.offset);
  let result = markdown;
  for (const splice of splices) result = spliceImageLine(result, splice.offset, splice.line);
  return { markdown: result, inserted: splices.length };
}
