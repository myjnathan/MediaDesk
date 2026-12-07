// Local image material library model. Assets are content-addressed: the id is
// the SHA-256 of the bytes, so importing identical bytes twice collapses onto
// one record and one file on disk. Everything here is local-only; nothing in
// this domain uploads or publishes on its own.

export type MediaLibraryErrorCode =
  | "INVALID_PAYLOAD"
  | "ASSET_IN_USE"
  | "MEDIA_ASSET_MISSING"
  | "CORRUPT_STORE";

export class MediaLibraryError extends Error {
  readonly code: MediaLibraryErrorCode;

  constructor(code: MediaLibraryErrorCode, message: string) {
    super(`MediaLibraryError: ${code}: ${message}`);
    this.name = "MediaLibraryError";
    this.code = code;
  }
}

export interface MediaAsset {
  id: string;
  sha256: string;
  fileName: string;
  mime: string;
  ext: string;
  width: number;
  height: number;
  byteSize: number;
  folder: string;
  tags: string[];
  alt: string;
  storagePath: string;
  createdAt: string;
  updatedAt: string;
}

export interface MediaAssetView extends MediaAsset {
  fileUrl: string;
  ref: string;
}

export interface MediaImportInput {
  bytes: Uint8Array;
  fileName: string;
  folder?: string;
  tags?: string[];
  alt?: string;
}

export interface MediaAssetPatch {
  folder?: string;
  tags?: string[];
  alt?: string;
}

export interface MediaSearchFilter {
  folder?: string;
  tag?: string;
  query?: string;
}

export interface ResolvedAssetUpload {
  id: string;
  path: string;
  fileUrl: string;
  mime: string;
  fileName: string;
  byteSize: number;
}

export const MEDIA_ASSETS_STORAGE_KEY = "media/assets.json";
export const MEDIA_BLOBS_DIR = "media/blobs";
export const MAX_MEDIA_BYTES = 20 * 1024 * 1024;
