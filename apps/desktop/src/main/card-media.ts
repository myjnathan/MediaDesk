// Shared main-process builder for card preview and export so both paths use
// the same local media-library selection, cover layout and image resolution.
// Only local asset metadata and already-imported blob bytes are read; nothing
// is uploaded or fetched.

import type { CardMaterialAsset } from "../../../../packages/core/src/studio/card-material.ts";
import {
  buildCardPages,
  type CardPage,
  type CardPageScale,
  type BuildCardPagesOptions,
} from "../../../../packages/core/src/studio/card-renderer.ts";
import { CardImageError, resolveCardImages } from "./card-images.ts";
import type { StudioInputContext } from "./studio-support.ts";

export interface CardVisualOptions {
  autoMedia: boolean;
  autoIllustration: boolean;
}

export function readCardVisualOptions(payload: Record<string, unknown>): CardVisualOptions | null {
  if (payload.autoMedia !== undefined && typeof payload.autoMedia !== "boolean") return null;
  if (payload.autoIllustration !== undefined && typeof payload.autoIllustration !== "boolean") return null;
  return {
    autoMedia: payload.autoMedia !== false,
    autoIllustration: payload.autoIllustration !== false,
  };
}

export interface BuildStudioCardPagesInput {
  markdown: string;
  title?: string;
  subtitle?: string;
  theme?: BuildCardPagesOptions["theme"];
  scale?: CardPageScale;
  visuals: CardVisualOptions;
}

function toMaterialAsset(asset: CardMaterialAsset): CardMaterialAsset {
  return {
    id: asset.id,
    alt: asset.alt,
    fileName: asset.fileName,
    folder: asset.folder,
    tags: asset.tags,
    width: asset.width,
    height: asset.height,
    mime: asset.mime,
    byteSize: asset.byteSize,
  };
}

export async function buildStudioCardPages(
  context: Pick<StudioInputContext, "mediaLibrary" | "readMediaAsset">,
  input: BuildStudioCardPagesInput,
): Promise<{ pages: CardPage[]; imageSources: Map<string, string> }> {
  let mediaAssets: CardMaterialAsset[] = [];
  if (input.visuals.autoMedia && context.mediaLibrary) {
    try {
      const views = await context.mediaLibrary.listAssets();
      mediaAssets = views.map((view) =>
        toMaterialAsset({
          id: view.id,
          alt: view.alt,
          fileName: view.fileName,
          folder: view.folder,
          tags: view.tags,
          width: view.width,
          height: view.height,
          mime: view.mime,
          byteSize: view.byteSize,
        }),
      );
    } catch (error) {
      console.warn("自动素材匹配已跳过：无法读取本地素材库。", error);
      mediaAssets = [];
    }
  }

  const build = (assets: readonly CardMaterialAsset[]): CardPage[] =>
    buildCardPages({
      markdown: input.markdown,
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.subtitle !== undefined ? { subtitle: input.subtitle } : {}),
      ...(input.theme !== undefined ? { theme: input.theme } : {}),
      ...(input.scale !== undefined ? { scale: input.scale } : {}),
      autoMedia: input.visuals.autoMedia,
      autoIllustration: input.visuals.autoIllustration,
      mediaAssets: assets,
    });

  let pages = build(mediaAssets);
  const coverRefs = pages.flatMap((page) => (page.coverImage ? [page.coverImage.ref] : []));
  let imageSources: Map<string, string>;
  try {
    imageSources = await resolveCardImages(context, input.markdown, coverRefs);
  } catch (error) {
    if (coverRefs.length > 0 && error instanceof CardImageError) {
      // A previously listed asset can fail local validation (missing/corrupt
      // bytes); keep the cover readable by falling back to the illustration.
      pages = build([]);
      imageSources = await resolveCardImages(context, input.markdown);
    } else {
      throw error;
    }
  }
  return { pages, imageSources };
}
