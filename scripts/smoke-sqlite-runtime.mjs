import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DRIVER = path.join(ROOT, "packages/core/src/storage/sqlite-storage-driver.ts");
const DRAFTS_KEY = "runtime/drafts.json";
const BRIEFINGS_KEY = "runtime/briefings.json";
export const LEGACY_DRAFT_ID = "draft_legacy_e2e";
export const LEGACY_TOKEN = "legacy-e2e-migration-token";
export const E2E_BRIEFING_SUMMARY = "E2E 今日简报：两家平台数据已汇总，建议聚焦一条选题。";

const PROBE = `
import fs from "node:fs";
import { SqliteStorageDriver } from ${JSON.stringify(DRIVER)};

const root = process.argv[2];
fs.mkdirSync(root + "/runtime", { recursive: true });
const drafts = Array.from({ length: 1200 }, (_, index) => ({
  id: "draft_" + index,
  title: "草稿 " + index,
  markdown: "创作者工具 sample-" + index,
}));
fs.writeFileSync(root + "/runtime/drafts.json", JSON.stringify(drafts));

const driver = new SqliteStorageDriver({ rootDir: root });
const migrated = driver.readJsonSync("runtime/drafts.json");
const started = performance.now();
const hits = await driver.search("创作者工具");
const ms = performance.now() - started;
driver.close();
console.log(JSON.stringify({
  migrated: Array.isArray(migrated) && migrated.length === 1200,
  hits: hits.length,
  ms,
}));
`;

async function runUnderElectron(probeSource, args) {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-sqlite-runtime-"));
  try {
    const probePath = path.join(workDir, "probe.mjs");
    await build({
      stdin: { contents: probeSource, resolveDir: ROOT, loader: "ts" },
      bundle: true,
      platform: "node",
      format: "esm",
      target: "node22",
      outfile: probePath,
      external: ["node:sqlite"],
      logLevel: "silent",
    });
    const require = createRequire(import.meta.url);
    const electronBinary = require("electron");
    const stdout = execFileSync(electronBinary, [probePath, ...args], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      encoding: "utf8",
      timeout: 60_000,
    });
    const line = stdout.trim().split("\n").filter(Boolean).at(-1);
    return JSON.parse(line);
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
}

/** Runs migration + FTS against Node's SQLite inside Electron's own runtime. */
export async function runSqliteRuntimeCheck() {
  const problems = [];
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-sqlite-electron-"));
  try {
    const result = await runUnderElectron(PROBE, [dataDir]);
    if (!result.migrated) problems.push("electron runtime: legacy JSON drafts were not migrated");
    if (!(result.hits > 0)) problems.push("electron runtime: FTS returned no draft hits");
    if (!(result.ms < 50)) {
      problems.push(`electron runtime: FTS over 1200 drafts took ${result.ms.toFixed(2)}ms (>= 50ms)`);
    }
    return { problems, result };
  } finally {
    await fs.rm(dataDir, { recursive: true, force: true });
  }
}

/** Seeds a legacy FileStorageDriver snapshot before the app launches. */
export async function seedLegacyDraft(dataDir) {
  const now = "2026-12-07T00:00:00.000Z";
  const draft = {
    id: LEGACY_DRAFT_ID,
    serverId: "",
    sourceDocumentId: "",
    source: "local",
    title: "迁移草稿 E2E",
    markdown: LEGACY_TOKEN,
    status: "draft",
    createdAt: now,
    updatedAt: now,
    fetchedAt: now,
    importedAt: now,
  };
  const briefing = {
    id: "brief_e2e_seed",
    generatedAt: now,
    summary: E2E_BRIEFING_SUMMARY,
    model: "e2e-model",
    sourceCount: 2,
    status: "generated",
  };
  await fs.mkdir(path.join(dataDir, "runtime"), { recursive: true });
  await fs.writeFile(path.join(dataDir, DRAFTS_KEY), JSON.stringify([draft]));
  await fs.writeFile(path.join(dataDir, BRIEFINGS_KEY), JSON.stringify([briefing]));
  return LEGACY_DRAFT_ID;
}

/** Confirms the launched Electron app migrated and indexed the seeded draft. */
export function verifyAppMigration(dataDir, draftId) {
  const problems = [];
  const db = new DatabaseSync(path.join(dataDir, "mediadesk.db"));
  try {
    const stored = db.prepare("SELECT value FROM storage WHERE key = ?").get(DRAFTS_KEY);
    if (!stored || !String(stored.value).includes(draftId)) {
      problems.push("app did not migrate the legacy draft into SQLite");
    }
    const hit = db
      .prepare("SELECT doc_id FROM storage_fts WHERE storage_fts MATCH ?")
      .get(`"${LEGACY_TOKEN}"`);
    if (!hit || hit.doc_id !== draftId) {
      problems.push("app did not index the migrated draft for FTS search");
    }
  } finally {
    db.close();
  }
  return problems;
}
