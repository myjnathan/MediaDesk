// Smart local cover material selection. Ranks the user's own media-library
// assets against the draft's topic words and the assets' tags/alt/file
// metadata. Pure, deterministic and local-only: it never reads files, clocks,
// the network or device paths, and returns null when nothing really matches so
// the cover keeps its editorial illustration.

export interface CardMaterialAsset {
  id: string;
  ref?: string;
  alt: string;
  fileName: string;
  folder: string;
  tags: readonly string[];
  width: number;
  height: number;
  mime?: string;
  byteSize?: number;
}

export interface CardCoverImage {
  ref: string;
  assetId: string;
  alt: string;
  reason: string;
  height: number;
}

export interface CardMaterialMatch {
  assetId: string;
  ref: string;
  alt: string;
  reason: string;
  matchedTerms: string[];
  score: number;
  width: number;
  height: number;
}

export interface SelectCardMaterialInput {
  markdown: string;
  title?: string;
  subtitle?: string;
  assets: readonly CardMaterialAsset[];
}

export interface PlanCardCoverImageInput extends SelectCardMaterialInput {
  height: number;
}

const SUPPORTED_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
]);
const MAX_ASSET_BYTES = 20 * 1024 * 1024;
const PREFERRED_ASPECT = 904 / 540;
const MIN_MATCH_SCORE = 3;

const LATIN_WORD = /[a-z0-9]+/g;
const CJK_RUN = /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]+/g;

// CJK bigrams plus Latin/digit words (>= 2 chars). A lone CJK glyph is kept
// as a single token so short tags still match without a dictionary.
function tokensOf(normalized: string): Set<string> {
  const tokens = new Set<string>();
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

function normalText(value: unknown): string {
  return typeof value === "string" ? value.normalize("NFC").toLowerCase().trim() : "";
}

function addWeightedTokens(
  weights: Map<string, number>,
  text: string,
  weight: number,
): void {
  for (const token of tokensOf(text)) {
    weights.set(token, (weights.get(token) ?? 0) + weight);
  }
}

function topicWeights(title: string | undefined, subtitle: string | undefined, markdown: string) {
  const weights = new Map<string, number>();
  addWeightedTokens(weights, normalText(title), 4);
  addWeightedTokens(weights, normalText(subtitle), 2);
  addWeightedTokens(weights, normalText(markdown), 1);
  return weights;
}

function aspectFit(width: number, height: number): number {
  if (!(width > 0) || !(height > 0)) return 0;
  const aspect = width / height;
  const fit = 1 / (1 + Math.abs(Math.log(aspect / PREFERRED_ASPECT)));
  return Math.round(fit * 1.5 * 1000) / 1000;
}

function altFor(asset: CardMaterialAsset): string {
  const alt = typeof asset.alt === "string" ? asset.alt.trim() : "";
  if (alt.length > 0) return alt;
  const tag = asset.tags.find((item) => typeof item === "string" && item.trim().length > 0);
  return tag?.trim() || asset.fileName.trim() || "素材图片";
}

function isUsableAsset(asset: CardMaterialAsset): boolean {
  if (!asset || typeof asset.id !== "string" || asset.id.trim().length === 0) return false;
  const mime = typeof asset.mime === "string" ? asset.mime.trim().toLowerCase() : "";
  if (mime.length > 0 && !SUPPORTED_MIME.has(mime)) return false;
  if (typeof asset.byteSize === "number" && (asset.byteSize <= 0 || asset.byteSize > MAX_ASSET_BYTES)) {
    return false;
  }
  return true;
}

export function selectCardMaterial(
  input: SelectCardMaterialInput,
): CardMaterialMatch | null {
  const assets = Array.isArray(input.assets) ? input.assets : [];
  if (assets.length === 0) return null;
  const weights = topicWeights(input.title, input.subtitle, input.markdown);
  if (weights.size === 0) return null;
  const headingText = normalText([input.title, input.subtitle].filter(Boolean).join(" "));
  const markdownText = normalText(input.markdown);

  let best: CardMaterialMatch | null = null;
  for (const asset of assets) {
    if (!isUsableAsset(asset)) continue;
    const tags = Array.isArray(asset.tags) ? asset.tags : [];
    const tagTokens = tokensOf(tags.map(normalText).join(" "));
    const labelTokens = tokensOf(
      [normalText(asset.alt), normalText(asset.fileName), normalText(asset.folder)].join(" "),
    );
    const matchedTags = new Set<string>();
    const matchedText = new Set<string>();
    let relevance = 0;

    for (const token of tagTokens) {
      const weight = weights.get(token);
      if (!weight) continue;
      relevance += weight * 3;
      matchedTags.add(token);
    }
    for (const token of labelTokens) {
      const weight = weights.get(token);
      if (!weight) continue;
      relevance += weight;
      matchedText.add(token);
    }
    const extraTerms = new Set<string>();
    for (const rawTag of tags) {
      const tag = normalText(rawTag);
      if (tag.length < 2) continue;
      if (headingText.includes(tag) || markdownText.includes(tag)) {
        relevance += 8;
        extraTerms.add(tag);
      }
    }

    const matchedTerms = [...new Set([...matchedTags, ...matchedText, ...extraTerms])].sort();
    if (relevance < MIN_MATCH_SCORE || matchedTerms.length === 0) continue;

    const score = Math.round((relevance + aspectFit(asset.width, asset.height)) * 1000) / 1000;
    const candidate: CardMaterialMatch = {
      assetId: asset.id,
      ref: typeof asset.ref === "string" && asset.ref.length > 0 ? asset.ref : `asset://${asset.id}`,
      alt: altFor(asset),
      reason: `标签/主题匹配「${matchedTerms.slice(0, 3).join("、")}」`,
      matchedTerms,
      score,
      width: asset.width,
      height: asset.height,
    };
    if (
      best === null ||
      candidate.score > best.score ||
      (candidate.score === best.score && candidate.assetId.localeCompare(best.assetId) < 0)
    ) {
      best = candidate;
    }
  }
  return best;
}

export function planCardCoverImage(
  input: PlanCardCoverImageInput,
): CardCoverImage | null {
  if (!(input.height > 0)) return null;
  const match = selectCardMaterial(input);
  if (!match) return null;
  return {
    ref: match.ref,
    assetId: match.assetId,
    alt: match.alt,
    reason: match.reason,
    height: Math.floor(input.height),
  };
}
