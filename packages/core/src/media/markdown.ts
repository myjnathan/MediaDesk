// Pure markdown helpers for the material library. Kept free of Node imports so
// the renderer can share the exact insertion semantics.
import type { MediaAsset } from "./types.ts";
import { MediaLibraryError } from "./types.ts";

const ASSET_PREFIX = "asset://";

export interface CaretSelection {
  start: number;
  end: number;
}

export function assetRef(id: string): string {
  return `${ASSET_PREFIX}${id}`;
}

export function isAssetRef(src: string): boolean {
  return src.toLowerCase().startsWith(ASSET_PREFIX);
}

export function assetIdFromRef(src: string): string {
  return src.slice(ASSET_PREFIX.length);
}

export function escapeAltText(alt: string): string {
  return alt.replace(/[\\[\]]/g, "\\$&");
}

export function insertImageAt(
  markdown: string,
  selection: CaretSelection,
  asset: Pick<MediaAsset, "id" | "alt">,
): string {
  const { start, end } = selection;
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    end > markdown.length
  ) {
    throw new MediaLibraryError(
      "INVALID_PAYLOAD",
      "caret offsets must be integers within the draft length",
    );
  }
  const image = `![${escapeAltText(asset.alt)}](${assetRef(asset.id)})`;
  return markdown.slice(0, start) + image + markdown.slice(end);
}

export function referencesAsset(markdown: string, id: string): boolean {
  return markdown.includes(assetRef(id));
}
