import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const ROOT = process.cwd();
const DIST_ROOT = path.join(ROOT, "dist");
const DIST_PACKAGES = path.join(DIST_ROOT, "packages");

async function runBuild() {
  await fsp.rm(DIST_ROOT, { recursive: true, force: true });
  await fsp.mkdir(DIST_PACKAGES, { recursive: true });

  await build({
    entryPoints: [path.join(ROOT, "packages/server/src/index.ts")],
    outfile: path.join(DIST_PACKAGES, "server/index.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    sourcemap: true,
  });

  const dshBundlePath = path.join(DIST_PACKAGES, "dsh-plugin/index.mjs");
  await build({
    entryPoints: [path.join(ROOT, "packages/dsh-plugin/src/index.ts")],
    outfile: dshBundlePath,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    sourcemap: true,
  });

  const dshMod = await import(pathToFileURL(dshBundlePath).href);
  if (dshMod.manifest) {
    await fsp.writeFile(
      path.join(DIST_PACKAGES, "dsh-plugin/manifest.json"),
      JSON.stringify(dshMod.manifest, null, 2) + "\n",
      "utf8",
    );
  }

  console.log("Built dist/packages cleanly.");
}

if (!fs.existsSync(path.join(ROOT, "apps/desktop/src/main/index.ts"))) {
  console.error("Run scripts/build-desktop.mjs from the repository root.");
  process.exit(1);
}

await runBuild();
