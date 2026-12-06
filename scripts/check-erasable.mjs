import fs from "node:fs";
import path from "node:path";

const tsFiles = [];
const rendererFiles = [];

function walk(dir, extFilter, out) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, extFilter, out);
    else if (extFilter.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
}

walk("packages", [".ts"], tsFiles);
walk("apps", [".ts"], tsFiles);
walk("tests", [".ts"], tsFiles);
walk(path.join("apps", "desktop", "src", "renderer"), [".html", ".css", ".mjs", ".js", ".ts"], rendererFiles);

if (tsFiles.length === 0) {
  console.error("No TypeScript source files found.");
  process.exit(1);
}

for (const anchor of [path.join(".ai", "specs", "00-prd-outline.md"), path.join(".ai", "specs", "01-tech-baseline.md")]) {
  if (!fs.existsSync(anchor)) {
    console.error(`Missing Gate 0 anchor file: ${anchor}`);
    process.exit(1);
  }
}

for (const file of tsFiles) {
  const content = fs.readFileSync(file, "utf8");
  const normalized = file.split(path.sep).join("/");
  if ((normalized.startsWith("apps/desktop/src/adapters/") || normalized.startsWith("packages/core/src/adapters/")) && content.includes("billing")) {
    console.error(`Boundary violation in ${file}: adapters must not import billing.`);
    process.exit(1);
  }
  if (normalized.startsWith("packages/core/") && /from\s+["']electron["']|import\(["']electron["']\)/.test(content)) {
    console.error(`Boundary violation in ${file}: packages/core must stay 100% free of Electron dependencies.`);
    process.exit(1);
  }
  if ((normalized.startsWith("apps/") || normalized.startsWith("packages/")) && /catch\s*(\([^)]*\))?\s*\{\s*\}/.test(content)) {
    console.error(`Anti-Slop violation in ${file}: empty silent catch block detected.`);
    process.exit(1);
  }
}

const bannedColorRegex = /#(d94e28|f97316|ea580c)\b/i;
for (const file of rendererFiles) {
  const content = fs.readFileSync(file, "utf8");
  if (bannedColorRegex.test(content)) {
    console.error(`Design token violation in ${file}: banned orange hex color detected (use Apple blue/graphite tokens).`);
    process.exit(1);
  }
}

console.log(`Checked ${tsFiles.length} TypeScript files and ${rendererFiles.length} renderer files with boundary + Anti-Slop rules.`);
