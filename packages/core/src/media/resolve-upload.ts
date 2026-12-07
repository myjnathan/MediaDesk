import {
  MediaUploadAssetError,
  type MediaUploader,
} from "../studio/media-rewrite.ts";
import { assetIdFromRef, isAssetRef } from "./markdown.ts";
import type { ResolvedAssetUpload } from "./types.ts";

export type MediaAssetResolver = (id: string) => Promise<ResolvedAssetUpload>;

// Wraps the platform uploader so `asset://<id>` sources resolve to the local
// file first. A missing asset surfaces as MediaUploadAssetError, which
// rewriteMarkdownMedia already maps to a MEDIA_ASSET_MISSING warning while
// leaving the draft markdown byte-identical.
export function createAssetResolvingUploader(options: {
  resolve: MediaAssetResolver;
  uploader: MediaUploader;
}): MediaUploader {
  return {
    async upload(input) {
      let src = input.src;
      if (isAssetRef(src)) {
        try {
          src = (await options.resolve(assetIdFromRef(src))).path;
        } catch {
          throw new MediaUploadAssetError(input.platform);
        }
      }
      return options.uploader.upload({ ...input, src });
    },
  };
}
