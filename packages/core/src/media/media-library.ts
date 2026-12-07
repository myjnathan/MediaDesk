import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { StorageDriver } from "../storage/storage-driver.ts";
import { parseImageMeta } from "./image-meta.ts";
import { referencesAsset, assetRef } from "./markdown.ts";
import {
  MAX_MEDIA_BYTES,
  MEDIA_ASSETS_STORAGE_KEY,
  MEDIA_BLOBS_DIR,
  MediaLibraryError,
  type MediaAsset,
  type MediaAssetPatch,
  type MediaAssetView,
  type MediaImportInput,
  type MediaSearchFilter,
  type ResolvedAssetUpload,
} from "./types.ts";

type MediaStorage = Pick<StorageDriver, "readJson" | "writeJson">;

export interface MediaLibraryOptions {
  storage: MediaStorage;
  rootDir: string;
  now?: () => Date;
}

function normalizeFileName(value: string): string {
  const withoutControls = Array.from(value.replace(/\\/g, "/"))
    .filter((ch) => ch.codePointAt(0)! >= 0x20 && ch.codePointAt(0) !== 0x7f)
    .join("");
  const base = path.basename(withoutControls).trim();
  return (base.length > 0 ? base : "image").slice(0, 200);
}

function normalizeFolder(value: string | undefined): string {
  return typeof value === "string" ? value.trim().slice(0, 80) : "";
}

function normalizeTags(value: readonly string[] | undefined): string[] {
  const tags: string[] = [];
  if (!Array.isArray(value)) return tags;
  for (const tag of value) {
    if (typeof tag !== "string") continue;
    const trimmed = tag.trim().slice(0, 40);
    if (trimmed.length === 0 || tags.includes(trimmed)) continue;
    tags.push(trimmed);
    if (tags.length >= 20) break;
  }
  return tags;
}

function normalizeQuery(value: string | undefined): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export class MediaLibrary {
  readonly #storage: MediaStorage;
  readonly #rootDir: string;
  readonly #now: () => Date;
  #chain: Promise<void> = Promise.resolve();
  #tempCounter = 0;

  constructor(options: MediaLibraryOptions) {
    if (typeof options.rootDir !== "string" || options.rootDir.length === 0) {
      throw new MediaLibraryError("INVALID_PAYLOAD", "media root directory is required");
    }
    this.#storage = options.storage;
    this.#rootDir = path.resolve(options.rootDir);
    this.#now = options.now ?? (() => new Date());
  }

  async importImage(input: MediaImportInput): Promise<MediaAssetView> {
    if (!(input.bytes instanceof Uint8Array) || input.bytes.length === 0) {
      throw new MediaLibraryError("INVALID_PAYLOAD", "image bytes are required");
    }
    if (input.bytes.length > MAX_MEDIA_BYTES) {
      throw new MediaLibraryError("INVALID_PAYLOAD", "image exceeds the media size limit");
    }
    const meta = parseImageMeta(input.bytes);
    if (!meta) {
      throw new MediaLibraryError("INVALID_PAYLOAD", "unsupported or corrupt image data");
    }
    const sha256 = crypto.createHash("sha256").update(input.bytes).digest("hex");
    const storagePath = `${MEDIA_BLOBS_DIR}/${sha256}${meta.ext}`;

    return this.#exclusive(async () => {
      const all = await this.#readAll();
      const existing = all.find((asset) => asset.sha256 === sha256);
      if (existing) {
        await this.#ensureBlob(existing.storagePath, input.bytes);
        return this.#view(existing);
      }
      const timestamp = this.#now().toISOString();
      const asset: MediaAsset = {
        id: sha256,
        sha256,
        fileName: normalizeFileName(input.fileName),
        mime: meta.mime,
        ext: meta.ext,
        width: meta.width,
        height: meta.height,
        byteSize: input.bytes.length,
        folder: normalizeFolder(input.folder),
        tags: normalizeTags(input.tags),
        alt: typeof input.alt === "string" ? input.alt.slice(0, 500) : "",
        storagePath,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await this.#ensureBlob(storagePath, input.bytes);
      all.push(asset);
      await this.#writeAll(all);
      return this.#view(asset);
    });
  }

  async listAssets(): Promise<MediaAssetView[]> {
    return (await this.#readAll()).sort(compareAssets).map((asset) => this.#view(asset));
  }

  async searchAssets(filter: MediaSearchFilter = {}): Promise<MediaAssetView[]> {
    const folder = typeof filter.folder === "string" ? filter.folder.trim() : "";
    const tag = normalizeQuery(filter.tag);
    const query = normalizeQuery(filter.query);
    const matched = (await this.#readAll()).filter((asset) => {
      if (folder.length > 0 && asset.folder !== folder) return false;
      if (tag.length > 0 && !asset.tags.some((item) => item.toLowerCase() === tag)) return false;
      if (query.length > 0) {
        const fileName = asset.fileName.toLowerCase();
        const alt = asset.alt.toLowerCase();
        if (!fileName.includes(query) && !alt.includes(query)) return false;
      }
      return true;
    });
    return matched.sort(compareAssets).map((asset) => this.#view(asset));
  }

  async updateAsset(id: string, patch: MediaAssetPatch): Promise<MediaAssetView> {
    return this.#exclusive(async () => {
      const all = await this.#readAll();
      const index = all.findIndex((asset) => asset.id === id);
      if (index < 0) {
        throw new MediaLibraryError("MEDIA_ASSET_MISSING", `asset ${id} does not exist`);
      }
      const current = all[index]!;
      const updated: MediaAsset = {
        ...current,
        folder: patch.folder !== undefined ? normalizeFolder(patch.folder) : current.folder,
        tags: patch.tags !== undefined ? normalizeTags(patch.tags) : current.tags,
        alt: patch.alt !== undefined ? patch.alt.slice(0, 500) : current.alt,
        updatedAt: this.#now().toISOString(),
      };
      all[index] = updated;
      await this.#writeAll(all);
      return this.#view(updated);
    });
  }

  async deleteAsset(id: string, references: readonly string[] = []): Promise<boolean> {
    return this.#exclusive(async () => {
      const all = await this.#readAll();
      const index = all.findIndex((asset) => asset.id === id);
      if (index < 0) {
        throw new MediaLibraryError("MEDIA_ASSET_MISSING", `asset ${id} does not exist`);
      }
      if (references.some((markdown) => typeof markdown === "string" && referencesAsset(markdown, id))) {
        throw new MediaLibraryError("ASSET_IN_USE", `asset ${id} is still referenced by a draft`);
      }
      const [removed] = all.splice(index, 1);
      await this.#writeAll(all);
      if (removed) await fs.rm(this.#absolute(removed.storagePath), { force: true });
      return true;
    });
  }

  async resolveAssetForUpload(id: string): Promise<ResolvedAssetUpload> {
    const asset = (await this.#readAll()).find((item) => item.id === id);
    if (!asset) {
      throw new MediaLibraryError("MEDIA_ASSET_MISSING", `asset ${id} does not exist`);
    }
    const absolute = this.#absolute(asset.storagePath);
    return {
      id: asset.id,
      path: absolute,
      fileUrl: pathToFileURL(absolute).href,
      mime: asset.mime,
      fileName: asset.fileName,
      byteSize: asset.byteSize,
    };
  }

  async #readAll(): Promise<MediaAsset[]> {
    let raw: unknown;
    try {
      raw = await this.#storage.readJson(MEDIA_ASSETS_STORAGE_KEY);
    } catch {
      throw new MediaLibraryError("CORRUPT_STORE", "media asset store is not valid JSON");
    }
    if (raw === null || raw === undefined) return [];
    if (!Array.isArray(raw)) {
      throw new MediaLibraryError("CORRUPT_STORE", "media asset store must be an array");
    }
    return raw as MediaAsset[];
  }

  async #writeAll(assets: MediaAsset[]): Promise<void> {
    await this.#storage.writeJson(MEDIA_ASSETS_STORAGE_KEY, assets);
  }

  async #ensureBlob(storagePath: string, bytes: Uint8Array): Promise<void> {
    const target = this.#absolute(storagePath);
    try {
      await fs.access(target);
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    await fs.mkdir(path.dirname(target), { recursive: true });
    const temp = `${target}.${process.pid}.${this.#tempCounter++}.tmp`;
    try {
      await fs.writeFile(temp, bytes);
      await fs.rename(temp, target);
    } catch (error) {
      await fs.rm(temp, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  #absolute(storagePath: string): string {
    const target = path.resolve(this.#rootDir, storagePath);
    if (target !== this.#rootDir && !target.startsWith(`${this.#rootDir}${path.sep}`)) {
      throw new MediaLibraryError("INVALID_PAYLOAD", "media path escapes the data root");
    }
    return target;
  }

  #view(asset: MediaAsset): MediaAssetView {
    return {
      ...asset,
      tags: [...asset.tags],
      fileUrl: pathToFileURL(this.#absolute(asset.storagePath)).href,
      ref: assetRef(asset.id),
    };
  }

  async #exclusive<T>(task: () => Promise<T>): Promise<T> {
    const previous = this.#chain;
    let release!: () => void;
    this.#chain = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await task();
    } finally {
      release();
    }
  }
}

function compareAssets(a: MediaAsset, b: MediaAsset): number {
  const byTime = b.createdAt.localeCompare(a.createdAt);
  return byTime !== 0 ? byTime : a.id.localeCompare(b.id);
}
