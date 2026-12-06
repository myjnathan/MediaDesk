import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const CHANNELS = path.join(ROOT, "apps/desktop/src/shared/ipc-channels.ts");
const RESULTS = path.join(ROOT, "apps/desktop/src/main/ipc-result.ts");
const SCAN_DIRS = [
  "apps/desktop/src/main",
  "apps/desktop/src/adapters",
  "apps/desktop/src/api-server",
  "apps/desktop/src/billing",
  "apps/desktop/src/core",
  "apps/desktop/src/preload",
  "packages",
];
const SOURCE_EXT = new Set([".ts", ".mjs"]);
const CODE = /^[A-Z][A-Z0-9_]+$/;

function read(file) {
  return fs.readFileSync(file, "utf8");
}

function between(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  if (start === -1) throw new Error(`missing marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  if (end === -1) throw new Error(`missing end marker: ${endMarker}`);
  return source.slice(start + startMarker.length, end);
}

function quotedCodes(block) {
  return [...block.matchAll(/"([A-Z][A-Z0-9_]+)"/g)].map((match) => match[1]);
}

function duplicates(values) {
  const seen = new Set();
  const dupes = new Set();
  for (const value of values) {
    if (seen.has(value)) dupes.add(value);
    seen.add(value);
  }
  return [...dupes];
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist") continue;
      walk(full, out);
    } else if (SOURCE_EXT.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

const channelsSource = read(CHANNELS);
const union = quotedCodes(
  between(channelsSource, "export type IpcErrorCode =", "export const IPC_ERROR_CODES"),
);
const listed = quotedCodes(
  between(channelsSource, "export const IPC_ERROR_CODES", "];"),
);
const messages = [
  ...between(read(RESULTS), "ERROR_MESSAGES", "};").matchAll(/^\s{2}([A-Z][A-Z0-9_]*):/gm),
].map((match) => match[1]);

const problems = [];
for (const [label, values] of [
  ["IpcErrorCode union", union],
  ["IPC_ERROR_CODES", listed],
  ["ERROR_MESSAGES", messages],
]) {
  for (const dupe of duplicates(values)) problems.push(`${label} duplicates ${dupe}`);
  for (const code of values) {
    if (!CODE.test(code)) problems.push(`${label} has malformed code ${code}`);
  }
}

const unionSet = new Set(union);
const listedSet = new Set(listed);
const messageSet = new Set(messages);
for (const code of unionSet) {
  if (!listedSet.has(code)) problems.push(`${code} is in the union but missing from IPC_ERROR_CODES`);
  if (!messageSet.has(code)) problems.push(`${code} is in the union but missing from ERROR_MESSAGES`);
}
for (const code of listedSet) {
  if (!unionSet.has(code)) problems.push(`${code} is listed in IPC_ERROR_CODES but not the union`);
}
for (const code of messageSet) {
  if (!unionSet.has(code)) problems.push(`${code} has an ERROR_MESSAGES entry but is not in the union`);
}

const files = SCAN_DIRS.flatMap((dir) => walk(path.join(ROOT, dir)));
const referenced = new Set();
for (const file of files) {
  const source = read(file);
  for (const match of source.matchAll(/"([A-Z][A-Z0-9_]+)"/g)) {
    if (unionSet.has(match[1])) referenced.add(match[1]);
  }
}
for (const code of unionSet) {
  if (!referenced.has(code)) problems.push(`${code} is declared but never emitted by production code`);
}

if (problems.length > 0) {
  console.error("Error-code contract check failed:");
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(`Error-code contract check passed: ${unionSet.size} codes consistent and live.`);
