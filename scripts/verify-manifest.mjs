import fs from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] ?? process.env.MEDIADESK_MANIFEST_ROOT ?? process.cwd());

const PRELOAD_CANDIDATES = [
  "dist/electron-vite/preload/index.cjs",
  "dist/electron-vite/preload/index.mjs",
];
const REQUIRED_FILES = [
  "dist/electron-vite/main/index.mjs",
  "dist/electron-vite/renderer/index.html",
  "dist/electron-vite/renderer/design-tokens.css",
  "package.json",
  "electron-builder.yml",
];
const READABILITY_LICENSE = "node_modules/@mozilla/readability/LICENSE.md";

function fileProblem(relative) {
  const full = path.join(root, relative);
  let stat;
  try {
    stat = fs.statSync(full);
  } catch (error) {
    if (error && error.code === "ENOENT") return `missing: ${relative}`;
    return `unreadable: ${relative} (${error instanceof Error ? error.message : String(error)})`;
  }
  if (!stat.isFile()) return `not a file: ${relative}`;
  if (stat.size === 0) return `empty: ${relative}`;
  return null;
}

function preloadProblem() {
  const existing = PRELOAD_CANDIDATES.filter((candidate) => fs.existsSync(path.join(root, candidate)));
  if (existing.length === 0) return `missing: ${PRELOAD_CANDIDATES.join(" or ")}`;
  let firstProblem = null;
  for (const candidate of existing) {
    const problem = fileProblem(candidate);
    if (problem === null) return null;
    firstProblem ??= problem;
  }
  return firstProblem ?? `missing: ${PRELOAD_CANDIDATES.join(" or ")}`;
}

function extraResourceSources() {
  const lines = fs.readFileSync(path.join(root, "electron-builder.yml"), "utf8").split(/\r?\n/);
  const start = lines.findIndex((line) => /^extraResources:\s*$/.test(line));
  if (start === -1) return [];
  const sources = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\s*$/.test(line) || /^\s*#/.test(line)) continue;
    if (/^\S/.test(line)) break;
    const match = line.match(/(?:-\s*)?from:\s*["']?([^"'\s#]+)["']?/);
    if (match) sources.push(match[1]);
  }
  return sources;
}

const problems = [];
let verified = 0;
for (const relative of REQUIRED_FILES) {
  const problem = fileProblem(relative);
  if (problem) problems.push(problem);
  else verified += 1;
}
const preload = preloadProblem();
if (preload) problems.push(preload);
else verified += 1;

if (!problems.some((problem) => problem.includes("electron-builder.yml"))) {
  const sources = extraResourceSources();
  if (!sources.includes(READABILITY_LICENSE)) {
    problems.push(`electron-builder.yml extraResources missing: ${READABILITY_LICENSE}`);
  }
  const checked = new Set();
  for (const source of sources) {
    const normalized = source.split(path.sep).join("/");
    if (checked.has(normalized)) continue;
    checked.add(normalized);
    const problem = fileProblem(normalized);
    if (problem) problems.push(problem);
    else verified += 1;
  }
}

if (problems.length > 0) {
  console.error("Release manifest verification failed:");
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

console.log(`Release manifest verified in ${root}: ${verified} artifacts present and non-empty.`);
