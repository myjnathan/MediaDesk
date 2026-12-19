import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { classifyCliCommand } from "../packages/core/src/agent/mediadesk-cli-tool.ts";
import { runMediaDeskCli, type CliHost } from "../packages/core/src/cli/index.ts";
import {
  DEFAULT_PRUNE_DAYS,
  DEFAULT_PRUNE_KEEP,
  MEDIA_PREVIEW_DIRNAME,
  runMediaCommand,
  type MediaCacheStats,
  type MediaPruneResult,
} from "../packages/core/src/cli/commands-media.ts";
import { listServerPresets } from "../packages/core/src/mcp-client/server-presets.ts";
import { buildPresetConfig } from "../apps/desktop/src/renderer-react/domain/mcp.ts";

const BASE_TIME = Date.parse("2026-12-19T09:00:00.000Z");
const SIZES = [100, 200, 300, 400, 500];
const DRAFT_BODY = "# 草稿正文\n\n这是不应被媒体清理删除的本地草稿。\n";
const SQLITE_SENTINEL = "SQLite FTS5 index sentinel — preserved verbatim";

interface Workspace {
  dir: string;
  previewDir: string;
  host: CliHost;
}

async function seedWorkspace(t: TestContext): Promise<Workspace> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "media-prune-"));
  t.after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });
  const previewDir = path.join(dir, MEDIA_PREVIEW_DIRNAME);
  await fs.mkdir(previewDir, { recursive: true });
  for (let index = 0; index < SIZES.length; index += 1) {
    const file = path.join(previewDir, `preview-${index}.png`);
    await fs.writeFile(file, Buffer.alloc(SIZES[index]!, 7));
    const seconds = Math.floor(BASE_TIME / 1000) - (index + 1) * 60;
    await fs.utimes(file, seconds, seconds);
  }
  await fs.writeFile(path.join(dir, "draft-1.md"), DRAFT_BODY, "utf8");
  await fs.writeFile(path.join(dir, "index.sqlite"), SQLITE_SENTINEL, "utf8");
  const host = {
    runtime: {},
    storage: {},
    dataDir: dir,
    now: () => new Date(BASE_TIME),
  } as unknown as CliHost;
  return { dir, previewDir, host };
}

async function listPreviewNames(previewDir: string): Promise<string[]> {
  return (await fs.readdir(previewDir)).sort();
}

test("media command constants match the documented defaults", () => {
  assert.equal(MEDIA_PREVIEW_DIRNAME, "agent-previews");
  assert.equal(DEFAULT_PRUNE_KEEP, 20);
  assert.equal(DEFAULT_PRUNE_DAYS, 7);
});

test("media stats reports exact preview count and total bytes", async (t) => {
  const { host } = await seedWorkspace(t);
  const response = await runMediaDeskCli("media stats", host);
  assert.equal(response.ok, true);
  assert.equal(response.command, "media stats");
  const stats = response.data as MediaCacheStats;
  assert.equal(stats.previewCount, 5);
  assert.equal(stats.previewBytes, SIZES.reduce((sum, size) => sum + size, 0));
  assert.equal(stats.preservedTextAssets, true);
  assert.ok(stats.previewDir.endsWith(MEDIA_PREVIEW_DIRNAME));
});

test("media stats returns zeroes when the preview directory is absent", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "media-empty-"));
  t.after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });
  const host = {
    runtime: {},
    storage: {},
    dataDir: dir,
    now: () => new Date(BASE_TIME),
  } as unknown as CliHost;
  const response = await runMediaDeskCli("media stats", host);
  assert.equal(response.ok, true);
  const stats = response.data as MediaCacheStats;
  assert.equal(stats.previewCount, 0);
  assert.equal(stats.previewBytes, 0);
});

test("media prune --dry-run reports would-be removals and leaves every file intact", async (t) => {
  const { host, previewDir } = await seedWorkspace(t);
  const response = await runMediaDeskCli("media prune --keep 2 --days 30 --dry-run", host);
  assert.equal(response.ok, true);
  const result = response.data as MediaPruneResult;
  assert.equal(result.dryRun, true);
  assert.equal(result.prunedCount, 3);
  assert.equal(result.freedBytes, 1200);
  assert.equal(result.remainingCount, 2);
  assert.equal(result.preservedTextAssets, true);
  assert.deepEqual(result.prunedFiles.sort(), ["preview-2.png", "preview-3.png", "preview-4.png"]);
  assert.deepEqual(await listPreviewNames(previewDir), [
    "preview-0.png",
    "preview-1.png",
    "preview-2.png",
    "preview-3.png",
    "preview-4.png",
  ]);
});

test("media prune removes oldest previews while preserving drafts and SQLite indexes", async (t) => {
  const { host, previewDir, dir } = await seedWorkspace(t);
  const response = await runMediaDeskCli("media prune --keep 2 --days 30", host);
  assert.equal(response.ok, true);
  assert.equal(response.mutated, true);
  const result = response.data as MediaPruneResult;
  assert.equal(result.dryRun, false);
  assert.equal(result.prunedCount, 3);
  assert.equal(result.freedBytes, 1200);
  assert.equal(result.remainingCount, 2);
  assert.equal(result.remainingBytes, 300);
  assert.equal(result.preservedTextAssets, true);
  assert.deepEqual(await listPreviewNames(previewDir), ["preview-0.png", "preview-1.png"]);
  assert.equal(await fs.readFile(path.join(dir, "draft-1.md"), "utf8"), DRAFT_BODY);
  assert.equal(await fs.readFile(path.join(dir, "index.sqlite"), "utf8"), SQLITE_SENTINEL);
});

test("media prune ages out files older than --days even when under --keep", async (t) => {
  const { host, previewDir } = await seedWorkspace(t);
  const response = await runMediaDeskCli("media prune --keep 5 --days 0", host);
  assert.equal(response.ok, true);
  const result = response.data as MediaPruneResult;
  assert.equal(result.prunedCount, 5);
  assert.deepEqual(await listPreviewNames(previewDir), []);
});

test("runMediaCommand rejects invalid flags, unknown subcommands and missing dataDir", async (t) => {
  const { host } = await seedWorkspace(t);
  const invalidKeep = await runMediaDeskCli("media prune --keep -3", host);
  assert.equal(invalidKeep.error?.code, "INVALID_ARGS");
  const invalidDays = await runMediaDeskCli("media prune --days abc", host);
  assert.equal(invalidDays.error?.code, "INVALID_ARGS");

  const unknown = await runMediaCommand("bogus", { positionals: [], flags: {} }, host);
  assert.equal(unknown.ok, false);
  assert.equal(unknown.error?.code, "UNKNOWN_SUBCOMMAND");

  const noDataDir = { runtime: {}, storage: {} } as unknown as CliHost;
  const missing = await runMediaCommand("stats", { positionals: [], flags: {} }, noDataDir);
  assert.equal(missing.error?.code, "MEDIA_DIR_UNAVAILABLE");
});

test("classifyCliCommand treats media stats as read and media prune as write", () => {
  assert.equal(classifyCliCommand("media stats").level, "read");
  assert.equal(classifyCliCommand("mediadesk media stats").level, "read");
  assert.equal(classifyCliCommand("media prune --keep 10").level, "write");
  assert.equal(classifyCliCommand("mediadesk media prune --days 0").level, "write");
});

test("help lists the media command surface", async (t) => {
  const { host } = await seedWorkspace(t);
  const response = await runMediaDeskCli("help", host);
  assert.equal(response.ok, true);
  const help = (response.data as { help: string }).help;
  assert.match(help, /mediadesk media stats \| prune/);
});

test("videohot MCP preset is exposed as a read-only stdio preset", () => {
  const preset = listServerPresets().find((item) => item.id === "videohot");
  assert.ok(preset);
  assert.equal(preset.transport, "stdio");
  assert.match(preset.label, /VideoHot/);
  const field = preset.fields.find((item) => item.key === "binaryPath");
  assert.ok(field);
  assert.equal(field.kind, "path");
  assert.equal(field.required, true);
});

test("buildPresetConfig spawns VideoHot in --mcp mode with path fallback", () => {
  const preset = listServerPresets().find((item) => item.id === "videohot");
  assert.ok(preset);

  const configured = buildPresetConfig(preset, { binaryPath: "D:\\Tools\\VideoHot.exe" });
  assert.equal(configured.id, "videohot");
  assert.equal(configured.transport, "stdio");
  assert.equal(configured.command, "D:\\Tools\\VideoHot.exe");
  assert.deepEqual(configured.args, ["--mcp"]);

  const fallback = buildPresetConfig(preset, { binaryPath: "" });
  assert.equal(fallback.command, "VideoHot.exe");
  assert.deepEqual(fallback.args, ["--mcp"]);

  const whitespace = buildPresetConfig(preset, { binaryPath: "   " });
  assert.equal(whitespace.command, "VideoHot.exe");
});
