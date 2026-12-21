// Project-side L0 helpers: deterministic build identity and isolated fault copies.
// Faults are applied only to a throw-away copy of the built app; the original is read-only here.
import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, writeFile, symlink, realpath } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

async function* walk(dir) {
  for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.isFile()) yield full;
  }
}

// Build identity = digest of package.json plus every file under dist (the code that actually runs).
export async function buildId(appRoot) {
  const root = resolve(appRoot);
  const hash = createHash("sha256");
  for (const file of [join(root, "package.json"), ...(await collect(join(root, "dist")))]) {
    hash.update(relative(root, file)).update("\0").update(await readFile(file)).update("\0");
  }
  return hash.digest("hex").slice(0, 16);
}

async function collect(dir) {
  const out = [];
  for await (const file of walk(dir)) out.push(file);
  return out;
}

const PATCH_ANCHOR = 'const saved = await saveWork(deps.dataDir, payload.title.slice(0, 100)';
const FAULTS = {
  // UI reports success but nothing new is written: reopen still shows the previous version.
  ghost_save: 'const __e = await fs$1.readdir(dir); if (__e.length >= 1) return ok(__e.sort().pop());\n',
  // A second save also overwrites page three with page two's bytes.
  spill_page3: 'const __e = await fs$1.readdir(dir); if (__e.length >= 1) files.set("03-图文.png", files.get("02-图文.png"));\n',
};

export async function prepareFault(appRoot, fault, outDir) {
  const src = resolve(appRoot);
  const dest = resolve(outDir);
  if (!FAULTS[fault]) throw new Error("unknown fault " + fault);
  await mkdir(dest, { recursive: true });
  await cp(join(src, "dist"), join(dest, "dist"), { recursive: true });
  await cp(join(src, "package.json"), join(dest, "package.json"));
  await symlink(await realpath(join(src, "node_modules")), join(dest, "node_modules"));
  const main = join(dest, "dist/electron-vite/main/index.mjs");
  const code = await readFile(main, "utf8");
  if (!code.includes(PATCH_ANCHOR)) throw new Error("patch anchor not found; fault copy refused");
  await writeFile(main, code.replace(PATCH_ANCHOR, FAULTS[fault] + PATCH_ANCHOR));
  return dest;
}

if (import.meta.url === "file://" + process.argv[1]) {
  const [cmd, a, b, c] = process.argv.slice(2);
  if (cmd === "id") console.log(await buildId(a));
  else if (cmd === "fault") console.log(await prepareFault(a, b, c));
  else { console.error("usage: build-id.mjs id <appRoot> | fault <appRoot> <fault> <outDir>"); process.exit(2); }
}
