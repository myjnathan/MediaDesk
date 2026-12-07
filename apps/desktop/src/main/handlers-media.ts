import type { IpcResult } from "../shared/ipc-contract.ts";
import {
  MediaLibraryError,
  MAX_MEDIA_BYTES,
  type MediaLibrary,
} from "../../../../packages/core/src/media/index.ts";
import { fail, isRecord, nonEmptyString, ok } from "./ipc-result.ts";

const MAX_BASE64_LENGTH = Math.ceil(MAX_MEDIA_BYTES / 3) * 4 + 8;

export interface MediaDraftSource {
  listDrafts(): Promise<Array<{ markdown?: string }>>;
}

export interface MediaHandlerDeps {
  mediaLibrary?: MediaLibrary;
  runtime?: MediaDraftSource;
}

type MediaHandler = (payload: unknown) => Promise<IpcResult<unknown>>;

function mapMediaError(error: unknown): IpcResult<never> {
  if (error instanceof MediaLibraryError) {
    if (error.code === "ASSET_IN_USE") return fail("ASSET_IN_USE");
    if (error.code === "MEDIA_ASSET_MISSING") return fail("MEDIA_ASSET_MISSING");
    if (error.code === "INVALID_PAYLOAD") return fail("INVALID_PAYLOAD");
    return fail("INTERNAL_ERROR");
  }
  return fail("INTERNAL_ERROR");
}

function readOptionalString(value: unknown): string | undefined | null {
  if (value === undefined) return undefined;
  return typeof value === "string" ? value : null;
}

function readTags(value: unknown): string[] | undefined | null {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((tag) => typeof tag !== "string")) return null;
  return value as string[];
}

function decodeBase64(value: unknown): Uint8Array | null {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_BASE64_LENGTH) {
    return null;
  }
  const bytes = Buffer.from(value, "base64");
  return bytes.length > 0 ? new Uint8Array(bytes) : null;
}

function filterOf(payload: unknown): { folder?: string; tag?: string; query?: string } | null {
  if (payload === undefined || payload === null) return {};
  if (!isRecord(payload)) return null;
  const folder = readOptionalString(payload.folder);
  const tag = readOptionalString(payload.tag);
  const query = readOptionalString(payload.query);
  if (folder === null || tag === null || query === null) return null;
  const filter: { folder?: string; tag?: string; query?: string } = {};
  if (folder !== undefined) filter.folder = folder;
  if (tag !== undefined) filter.tag = tag;
  if (query !== undefined) filter.query = query;
  return filter;
}

export function createMediaHandlers(deps: MediaHandlerDeps): Record<string, MediaHandler> {
  const requireLibrary = (): MediaLibrary | null => deps.mediaLibrary ?? null;

  const importAsset: MediaHandler = async (payload) => {
    const library = requireLibrary();
    if (!library) return fail("INTERNAL_ERROR");
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const fileName = nonEmptyString(payload.fileName);
    const bytes = decodeBase64(payload.base64);
    const folder = readOptionalString(payload.folder);
    const alt = readOptionalString(payload.alt);
    const tags = readTags(payload.tags);
    if (!fileName || !bytes || folder === null || alt === null || tags === null) {
      return fail("INVALID_PAYLOAD");
    }
    try {
      return ok({
        asset: await library.importImage({
          bytes,
          fileName,
          ...(folder !== undefined ? { folder } : {}),
          ...(alt !== undefined ? { alt } : {}),
          ...(tags !== undefined ? { tags } : {}),
        }),
      });
    } catch (error) {
      return mapMediaError(error);
    }
  };

  const listAssets: MediaHandler = async () => {
    const library = requireLibrary();
    if (!library) return fail("INTERNAL_ERROR");
    try {
      return ok({ assets: await library.listAssets() });
    } catch (error) {
      return mapMediaError(error);
    }
  };

  const searchAssets: MediaHandler = async (payload) => {
    const library = requireLibrary();
    if (!library) return fail("INTERNAL_ERROR");
    const filter = filterOf(payload);
    if (!filter) return fail("INVALID_PAYLOAD");
    try {
      return ok({ assets: await library.searchAssets(filter) });
    } catch (error) {
      return mapMediaError(error);
    }
  };

  const updateMeta: MediaHandler = async (payload) => {
    const library = requireLibrary();
    if (!library) return fail("INTERNAL_ERROR");
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const id = nonEmptyString(payload.id);
    const folder = readOptionalString(payload.folder);
    const alt = readOptionalString(payload.alt);
    const tags = readTags(payload.tags);
    if (!id || folder === null || alt === null || tags === null) return fail("INVALID_PAYLOAD");
    const patch: { folder?: string; alt?: string; tags?: string[] } = {};
    if (folder !== undefined) patch.folder = folder;
    if (alt !== undefined) patch.alt = alt;
    if (tags !== undefined) patch.tags = tags;
    try {
      return ok({ asset: await library.updateAsset(id, patch) });
    } catch (error) {
      return mapMediaError(error);
    }
  };

  const deleteAsset: MediaHandler = async (payload) => {
    const library = requireLibrary();
    if (!library) return fail("INTERNAL_ERROR");
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const id = nonEmptyString(payload.id);
    if (!id) return fail("INVALID_PAYLOAD");
    let references: string[] = [];
    if (deps.runtime) {
      try {
        references = (await deps.runtime.listDrafts())
          .map((draft) => draft.markdown)
          .filter((markdown): markdown is string => typeof markdown === "string");
      } catch {
        return fail("INTERNAL_ERROR");
      }
    }
    try {
      await library.deleteAsset(id, references);
      return ok({ deleted: true });
    } catch (error) {
      return mapMediaError(error);
    }
  };

  return {
    "media:import": importAsset,
    "media:list": listAssets,
    "media:search": searchAssets,
    "media:update-meta": updateMeta,
    "media:delete": deleteAsset,
  };
}
