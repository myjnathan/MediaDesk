/**
 * Sprite bytes -> decoded frames for the Option A fluffy engine. Every asset
 * travels the `muse:read-asset` IPC bridge, so no network request is made and
 * the `connect-src 'none'` CSP holds.
 */
import type { MusePetSkin } from "../../../../../packages/core/src/muse-3d/types.ts";
import {
  MUSE_PET_POSES,
  museSkinAssetName,
  type MuseAssetName,
} from "../../shared/muse-assets.ts";
import { loadMuseAsset } from "./muse-vrm-assets.ts";

export type FluffyImage = CanvasImageSource;

const decoded = new Map<MuseAssetName, FluffyImage>();
const pending = new Map<MuseAssetName, Promise<FluffyImage | null>>();

function decodeViaImage(blob: Blob): Promise<FluffyImage | null> {
  const scope = globalThis as { Image?: new () => HTMLImageElement };
  const ImageCtor = scope.Image;
  if (!ImageCtor || typeof URL?.createObjectURL !== "function") {
    return Promise.resolve(null);
  }
  const url = URL.createObjectURL(blob);
  return new Promise((resolve) => {
    const image = new ImageCtor();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    image.src = url;
  });
}

async function decodeAsset(name: MuseAssetName): Promise<FluffyImage | null> {
  const buffer = await loadMuseAsset(name);
  const blob = new Blob([buffer], { type: "image/webp" });
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(blob);
    } catch (error) {
      // Older hosts can lack WebP ImageBitmap support; decode via <img> below.
      void error;
    }
  }
  return decodeViaImage(blob);
}

/** Return the decoded sprite if ready, otherwise start a cached async load. */
export function imageFor(name: MuseAssetName): FluffyImage | null {
  const ready = decoded.get(name);
  if (ready) return ready;
  if (!pending.has(name)) {
    const task = decodeAsset(name)
      .then((image) => {
        if (image) decoded.set(name, image);
        return image;
      })
      .catch((error) => {
        // Headless tests have no IPC bridge; the placeholder stays on screen.
        void error;
        return null;
      })
      .finally(() => pending.delete(name));
    pending.set(name, task);
  }
  return null;
}

export function hasDecoded(name: MuseAssetName): boolean {
  return decoded.has(name);
}

export function preloadSkin(skin: MusePetSkin): void {
  for (const pose of MUSE_PET_POSES) imageFor(museSkinAssetName(skin, pose));
}
