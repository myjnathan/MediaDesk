import fs from "node:fs";
import path from "node:path";

const tsFiles = [];
const rendererFiles = [];

function walk(dir, extFilter, out) {
  const generatedDshRuntime = path.join("apps", "desktop", "resources", "dsh", "runtime");
  if (dir === generatedDshRuntime || dir.startsWith(generatedDshRuntime + path.sep)) return;
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, extFilter, out);
    else if (extFilter.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
}

walk("packages", [".ts"], tsFiles);
walk("apps", [".ts", ".tsx"], tsFiles);
walk("tests", [".ts"], tsFiles);
walk(path.join("apps", "desktop", "src", "renderer"), [".html", ".css", ".mjs", ".js", ".ts"], rendererFiles);
walk(
  path.join("apps", "desktop", "src", "renderer-react"),
  [".html", ".css", ".mjs", ".js", ".ts", ".tsx"],
  rendererFiles,
);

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

const ORANGE_REGEX = /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b/i;
const RAW_COLOR_REGEX = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;
const FUNCTIONAL_COLOR_REGEX = /\b(?:rgba?|hsla?)\s*\(/i;
const designTokensFile = path.join("apps", "desktop", "src", "renderer", "design-tokens.css");

for (const file of rendererFiles) {
  const content = fs.readFileSync(file, "utf8");
  if (ORANGE_REGEX.test(content)) {
    console.error(
      `Design token violation in ${file}: banned orange color detected (use Apple blue/graphite tokens).`,
    );
    process.exit(1);
  }
  if (path.resolve(file) === path.resolve(designTokensFile)) continue;
  if (RAW_COLOR_REGEX.test(content)) {
    console.error(
      `Design token violation in ${file}: raw hex color detected; consume design-tokens.css variables instead.`,
    );
    process.exit(1);
  }
  if (FUNCTIONAL_COLOR_REGEX.test(content)) {
    console.error(
      `Design token violation in ${file}: raw rgb()/hsl() color detected; consume design-tokens.css variables instead.`,
    );
    process.exit(1);
  }
}

if (!fs.existsSync(designTokensFile)) {
  console.error(`Missing design tokens file: ${designTokensFile}`);
  process.exit(1);
}
const tokens = fs.readFileSync(designTokensFile, "utf8");
const studioFiles = [];
walk(path.join("packages", "core", "src", "studio"), [".ts"], studioFiles);
for (const file of studioFiles) {
  const content = fs.readFileSync(file, "utf8");
  if (ORANGE_REGEX.test(content)) {
    console.error(`Design token violation in ${file}: banned orange color detected.`);
    process.exit(1);
  }
  if (RAW_COLOR_REGEX.test(content)) {
    console.error(
      `Design token violation in ${file}: raw hex color detected; studio colors must come from design-tokens.css.`,
    );
    process.exit(1);
  }
  if (FUNCTIONAL_COLOR_REGEX.test(content)) {
    console.error(
      `Design token violation in ${file}: raw rgb()/hsl() color detected; studio colors must come from design-tokens.css.`,
    );
    process.exit(1);
  }
}
for (const token of [
  "--brand-blue",
  "--brand-blue-strong",
  "--graphite-900",
  "--graphite-700",
  "--graphite-500",
  "--graphite-300",
  "--graphite-100",
  "--graphite-50",
]) {
  if (!new RegExp(`${token}\\s*:`).test(tokens)) {
    console.error(`Design token violation: ${designTokensFile} is missing ${token}.`);
    process.exit(1);
  }
}
for (const token of [
  "--studio-bg",
  "--studio-fg",
  "--studio-muted",
  "--studio-accent",
  "--studio-rule",
  "--studio-quote-bg",
  "--studio-code-bg",
  "--studio-title",
]) {
  if (!new RegExp(`${token}\\s*:`).test(tokens)) {
    console.error(`Design token violation: ${designTokensFile} is missing ${token}.`);
    process.exit(1);
  }
}
for (const theme of ["apple", "paper", "ink"]) {
  if (!new RegExp(`\\.studio-theme-${theme}\\s*\\{`).test(tokens)) {
    console.error(`Design token violation: ${designTokensFile} is missing .studio-theme-${theme}.`);
    process.exit(1);
  }
}

console.log(
  `Checked ${tsFiles.length} TypeScript files, ${studioFiles.length} studio files, and ${rendererFiles.length} renderer files with boundary + Anti-Slop rules.`,
);
