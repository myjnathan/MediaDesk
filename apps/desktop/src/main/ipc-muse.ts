import fs from "node:fs/promises";
import path from "node:path";
import {
  isMuseAssetName,
  type MuseAssetName,
} from "../shared/muse-assets.ts";
import { fail, isRecord, ok } from "./ipc-result.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";

type MuseHandlers = Pick<IpcHandlers, "muse:read-asset">;

function assetRoots(deps: DesktopIpcDependencies): string[] {
  const roots: string[] = [];
  if (deps.rendererDir) roots.push(path.join(deps.rendererDir, "muse"));
  // Source checkouts (unit tests, `electron-vite dev`) do not have a renderer
  // output dir yet; the tracked public folder is the only graceful fallback.
  roots.push(path.resolve(process.cwd(), "apps/desktop/src/renderer-react/public/muse"));
  return roots;
}

async function readAsset(deps: DesktopIpcDependencies, name: MuseAssetName): Promise<Uint8Array | null> {
  for (const root of assetRoots(deps)) {
    const base = path.resolve(root);
    const file = path.resolve(base, name);
    // The allowlist already forbids traversal; resolving again proves that a
    // future entry can never point outside its asset root.
    if (!file.startsWith(`${base}${path.sep}`)) continue;
    try {
      return new Uint8Array(await fs.readFile(file));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return null;
}

export function createMuseHandlers(deps: DesktopIpcDependencies): MuseHandlers {
  return {
    "muse:read-asset": async (payload) => {
      const record = isRecord(payload) ? payload : null;
      const name = record?.name;
      if (!isMuseAssetName(name)) {
        return fail("PATH_NOT_ALLOWED", "Muse asset is not on the bundled allowlist");
      }
      const bytes = await readAsset(deps, name);
      if (!bytes) return fail("INVALID_ASSET", `Bundled Muse asset is missing: ${name}`);
      return ok({ bytes });
    },
  };
}
