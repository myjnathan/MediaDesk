import fs from "node:fs";
import path from "node:path";

const roots = ["apps", "tests"];
const files = [];

function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith(".ts")) files.push(full);
  }
}

for (const root of roots) walk(root);

if (files.length === 0) {
  console.error("No TypeScript source files found.");
  process.exit(1);
}

for (const file of files) {
  const content = fs.readFileSync(file, "utf8");
  if (file.startsWith(`apps${path.sep}desktop${path.sep}src${path.sep}adapters`) && content.includes("billing")) {
    console.error(`Boundary violation in ${file}: adapters must not import billing.`);
    process.exit(1);
  }
}

console.log(`Checked ${files.length} TypeScript files with boundary rules.`);
