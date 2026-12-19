import { createHash } from "node:crypto";
import { cardPhotoPattern } from "../../../../packages/core/src/studio/card-renderer.ts";

import type { StudioInputContext } from "./studio-support.ts";
import type { MediaAssetView as CardImageAsset } from "../../../../packages/core/src/media/types.ts";

export class CardImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CardImageError";
  }
}

const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
const FENCE_RE = /^\s*(`{3,}|~{3,})/;

function imageError(index: number): CardImageError {
  return new CardImageError(`第 ${index} 张图片无法加载，请从素材库重新插入`);
}

function extractImageSources(markdown: string): string[] {
  const sources: string[] = [];
  let fence: { char: string; length: number } | null = null;
  for (const line of markdown.split(/\r?\n/)) {
    const marker = FENCE_RE.exec(line)?.[1];
    if (fence !== null) {
      const closes = marker && marker[0] === fence.char &&
        marker.length >= fence.length && line.trim() === marker;
      if (closes) fence = null;
      continue;
    }
    if (marker) {
      fence = { char: marker[0], length: marker.length };
      continue;
    }
    for (const match of line.matchAll(cardPhotoPattern())) sources.push(match[2]!.trim());
  }
  return sources;
}

export async function resolveCardImages(
  context: Pick<StudioInputContext, "mediaLibrary" | "readMediaAsset">,
  markdown: string,
  extraSources: readonly string[] = [],
): Promise<Map<string, string>> {
  const sources = extractImageSources(markdown);
  for (const source of extraSources) {
    if (typeof source === "string" && source.length > 0 && !sources.includes(source)) {
      sources.push(source);
    }
  }
  const resolved = new Map<string, string>();
  if (sources.length === 0) return resolved;
  let assets: readonly CardImageAsset[];
  try {
    assets = context.mediaLibrary ? await context.mediaLibrary.listAssets() : [];
  } catch {
    throw imageError(1);
  }
  const bySrc = new Map<string, CardImageAsset>();
  for (const asset of assets) {
    if (typeof asset.ref === "string" && asset.ref.startsWith("asset://")) {
      bySrc.set(asset.ref, asset);
    }
    if (typeof asset.fileUrl === "string" && asset.fileUrl.length > 0) {
      bySrc.set(asset.fileUrl, asset);
    }
  }
  const cache = new Map<string, string>();
  let totalBytes = 0;
  for (const [offset, src] of sources.entries()) {
    const index = offset + 1;
    try {
      if (/^data:/i.test(src)) throw imageError(index);
      const asset = bySrc.get(src);
      if (!asset) throw imageError(index);
      const mime = (asset.mime || "").trim().toLowerCase();
      if (!ALLOWED_MIME.has(mime)) throw imageError(index);
      totalBytes += asset.byteSize;
      if (totalBytes > MAX_TOTAL_BYTES) throw new CardImageError(`第 ${index} 张图片超出本次 20 MB 限额，请压缩图片或拆分文稿。`);
      const cached = cache.get(asset.fileUrl);
      if (cached !== undefined) { resolved.set(src, cached); continue; }
      const read = await context.readMediaAsset(asset.fileUrl);
      const bytes = read?.bytes;
      if (!(bytes instanceof Uint8Array)) throw imageError(index);
      if (bytes.byteLength !== asset.byteSize) throw imageError(index);
      const expected = (asset.sha256 || "").trim().toLowerCase();
      const digest = createHash("sha256").update(bytes).digest("hex");
      if (!expected || digest !== expected) throw imageError(index);
      const dataUrl = `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
      cache.set(asset.fileUrl, dataUrl);
      resolved.set(src, dataUrl);
    } catch (error) {
      if (error instanceof CardImageError) throw error;
      throw imageError(index);
    }
  }
  return resolved;
}
