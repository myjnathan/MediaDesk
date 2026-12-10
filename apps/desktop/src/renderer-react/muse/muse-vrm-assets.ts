/**
 * Renderer-side loader for the bundled VRM/VRMA binaries. The strict CSP
 * (`connect-src 'none'`) forbids every network request, so the bytes arrive
 * through the `muse:read-asset` IPC bridge and are cached in memory by name.
 * Loading the same clip after a finish rebuild never touches disk again.
 */
import type { MuseAssetName } from "../../shared/muse-assets.ts";

interface MuseAssetBridge {
  invoke(channel: string, payload?: unknown): Promise<unknown>;
}

interface AssetResponse {
  ok?: boolean;
  data?: { bytes?: Uint8Array | ArrayBuffer };
  error?: { code?: string; message?: string };
}

const cache = new Map<MuseAssetName, Promise<ArrayBuffer>>();

function bridge(): MuseAssetBridge | null {
  const scope = globalThis as { creatorhub?: MuseAssetBridge };
  const api = scope.creatorhub;
  return api && typeof api.invoke === "function" ? api : null;
}

function toArrayBuffer(bytes: Uint8Array | ArrayBuffer): ArrayBuffer {
  if (bytes instanceof ArrayBuffer) return bytes;
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function decode(response: unknown, name: MuseAssetName): ArrayBuffer {
  if (typeof response !== "object" || response === null) {
    throw new Error(`Muse asset bridge returned no payload for ${name}`);
  }
  const result = response as AssetResponse;
  const bytes = result.data?.bytes;
  if (result.ok !== true || !bytes) {
    const detail = result.error?.message ?? result.error?.code ?? "unknown error";
    throw new Error(`Muse asset ${name} could not be read: ${detail}`);
  }
  return toArrayBuffer(bytes);
}

export function loadMuseAsset(name: MuseAssetName): Promise<ArrayBuffer> {
  const cached = cache.get(name);
  if (cached) return cached;
  const api = bridge();
  const request =
    api === null
      ? Promise.reject(new Error("Muse assets need the Electron creatorhub bridge"))
      : api.invoke("muse:read-asset", { name }).then((response) => decode(response, name));
  cache.set(name, request);
  // A failed read must not poison the cache for a later retry.
  request.catch(() => cache.delete(name));
  return request;
}
