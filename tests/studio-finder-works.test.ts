import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { searchLibrary } from "../apps/desktop/src/main/creator-library-search.ts";
import type { LibraryDoc } from "../apps/desktop/src/main/creator-library-store.ts";
import {
  approvalStatus,
  describeBilingual,
  describeLegacy,
  formatWorkTime,
  handoffStateLabel,
  parseWorkKey,
  recordLabel,
} from "../apps/desktop/src/renderer-react/domain/works.ts";
import {
  requestSourceFocus,
  subscribeSourceFocus,
  takeSourceFocus,
} from "../apps/desktop/src/renderer-react/ui/source-focus.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const RENDERER = path.join(ROOT, "apps/desktop/src/renderer-react");
const RAW_COLOR = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b|\b(?:rgba?|hsla?)\s*\(/i;
const ORANGE = /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b/i;
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F02F}]/u;

function source(relative: string): string {
  return fs.readFileSync(path.join(RENDERER, relative), "utf8");
}

test("Finder modal searches works, bilingual, sources, wiki, tasks and settings for current identity", () => {
  const dialog = source("ui/drawers/FinderModal.tsx");
  for (const token of [
    "bilingualList", "legacy", "hits", "topics", "schedule", "delegates",
    '"作品"', '"资料与 Wiki"', '"任务与排期"', '"设置"',
    'op: "search"', 'op: "wiki-list"', 'op: "list"', 'op: "delegate-list"',
    "bilingual:", "legacy:", "wiki:", "file:", "schedule:", "delegate:",
    'requestSourceFocus({ kind: "file"', 'requestSourceFocus({ kind: "wiki"',
    "setDrawer(item.drawer)", "accountKey", "仅搜索当前创作身份 · 本机结果 · 设置入口仅跳转",
    'aria-label="全局关键词"', "firstEntry.onSelect()",
  ]) {
    assert.ok(dialog.includes(token), `FinderModal missing ${token}`);
  }
  const shell = source("ui/AppShell.tsx");
  assert.match(shell, /event\.key\.toLowerCase\(\) === "k"/);
  assert.match(shell, /event\.preventDefault\(\)/);
  assert.match(shell, /state\.setDrawer\(null\)/);
  const conversation = source("ui/ConversationPane.tsx");
  assert.match(conversation, /setDrawer\("finder"\)/);
});

test("Source focus bus delivers targets once and isolates subscribers", () => {
  requestSourceFocus({ kind: "file", folderId: "fl_1", relPath: "外景/湖面.txt" });
  const received: string[] = [];
  const unsubscribe = subscribeSourceFocus(() => received.push("changed"));
  const focus = takeSourceFocus();
  assert.deepEqual(focus, { kind: "file", folderId: "fl_1", relPath: "外景/湖面.txt" });
  assert.equal(takeSourceFocus(), null);
  requestSourceFocus({ kind: "wiki", topicId: "wk_1" });
  assert.equal(received.length, 1);
  assert.deepEqual(takeSourceFocus(), { kind: "wiki", topicId: "wk_1" });
  unsubscribe();
  const library = source("ui/sources/useLibrary.ts");
  assert.match(library, /takeSourceFocus\(\)/);
  assert.match(library, /subscribeSourceFocus\(consume\)/);
  assert.match(library, /if \(target\.kind === "file"\)/);
  assert.match(library, /void openTopic\(target\.topicId\)/);
});

test("Works domain separates bilingual and legacy works with stable status labels", () => {
  assert.deepEqual(parseWorkKey("bilingual:bl-1"), { kind: "bilingual", id: "bl-1" });
  assert.deepEqual(parseWorkKey("legacy:1700000000000-aaa"), { kind: "legacy", id: "1700000000000-aaa" });
  assert.equal(parseWorkKey(null), null);
  assert.equal(parseWorkKey("bad:1"), null);

  const summary = {
    id: "bl-1",
    goal: "周末散步双语",
    updatedAt: "2026-12-21T00:00:00.000Z",
    xhs: { title: "周末散步图文", revision: 2, approval: "approved" as const, cards: 4 },
    x: { text: "Weekend walk notes", revision: 3, approval: "approved" as const, posts: 1 },
  };
  const approved = describeBilingual(summary);
  assert.equal(approved.key, "bilingual:bl-1");
  assert.equal(approved.kind, "bilingual");
  assert.equal(approved.title, "周末散步图文");
  assert.match(approved.meta, /周末散步双语 · 小红书 v2 · X v3 · 4 张图卡/);
  assert.equal(approved.status, "已审核 · 待分发");
  assert.equal(approved.ok, true);
  assert.match(approved.search, /Weekend walk notes/);

  const unapproved = describeBilingual({
    ...summary,
    xhs: { ...summary.xhs, approval: "unapproved" },
  });
  assert.equal(unapproved.status, "待审核");
  assert.equal(unapproved.ok, false);

  const done = describeBilingual(summary, {
    schemaVersion: 1,
    targets: {
      "xiaohongshu-cn": {
        target: "xiaohongshu-cn", state: "done", revision: 2, version: "v1",
        digest: "a".repeat(64), attempts: 1, at: "2026-12-21T00:00:00.000Z", message: "本地核对完成",
      },
    },
  });
  assert.equal(done.status, "草稿已回读");
  assert.equal(done.ok, true);

  const pending = describeBilingual(summary, {
    schemaVersion: 1,
    targets: {
      "x-en": {
        target: "x-en", state: "pending", revision: 3, version: "v1",
        digest: "b".repeat(64), attempts: 1, at: "2026-12-21T00:00:00.000Z", message: "待核实",
      },
    },
  });
  assert.equal(pending.status, "待核实");
  assert.equal(pending.ok, false);

  const legacy = describeLegacy({ id: "1700000000000-aaa", title: "雨天手机摄影", count: 4, video: true, article: false });
  assert.equal(legacy.key, "legacy:1700000000000-aaa");
  assert.equal(legacy.title, "雨天手机摄影");
  assert.match(legacy.meta, /4 个文件 · 含短片 · 历史单语作品/);
  assert.equal(legacy.status, "模拟交接");
  assert.equal(legacy.ok, true);
  assert.ok(legacy.sortKey > 0);

  assert.deepEqual(approvalStatus("approved"), { label: "已审核", ok: true });
  assert.deepEqual(approvalStatus("unapproved"), { label: "待审核", ok: false });
  assert.equal(handoffStateLabel("done"), "已核对回执");
  assert.equal(handoffStateLabel("pending"), "待核实");
  assert.equal(handoffStateLabel("rejected"), "已拒绝");
  assert.equal(handoffStateLabel(undefined), "未分发");
  assert.equal(recordLabel(undefined), "尚无本地交接记录");
  assert.equal(formatWorkTime("not-a-date"), "not-a-date");
});

test("Craft Floor: clean-slate finder, works and sources files stay token-only, icon-only and within LOC budget", () => {
  const files = [
    "ui/drawers/FinderModal.tsx",
    "ui/source-focus.ts",
    "ui/WorkDetailDrawer.tsx",
    "ui/WorksWorkspace.tsx",
  ];
  const extra = [
    "ui/sources/useLibrary.ts",
    "ui/sources/library-view.ts",
    "ui/sources/LibraryList.tsx",
    "ui/sources/LibraryRail.tsx",
    "domain/works.ts",
    "ui/pages.css",
    "ui/archive.css",
  ];
  const tokens = fs.readFileSync(path.join(ROOT, "apps/desktop/src/renderer/design-tokens.css"), "utf8");
  const definedTokens = new Set([...tokens.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((match) => match[1]));
  for (const rel of [...files, ...extra]) {
    const file = path.join(RENDERER, rel);
    assert.equal(fs.existsSync(file), true, `missing ${rel}`);
    const text = fs.readFileSync(file, "utf8");
    assert.equal(RAW_COLOR.test(text), false, `${rel} contains a raw color`);
    assert.equal(ORANGE.test(text), false, `${rel} contains banned orange`);
    assert.equal(EMOJI.test(text), false, `${rel} contains an emoji glyph`);
    if (!rel.endsWith(".css")) assert.ok(text.split("\n").length <= 400, `${rel} exceeds 400 LOC`);
    assert.equal(/catch\s*(\([^)]*\))?\s*\{\s*\}/.test(text), false, `${rel} has an empty catch`);
    if (rel.endsWith(".css")) {
      const used = [...text.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)].map((match) => match[1]);
      assert.ok(used.length > 0, `${rel} should consume design tokens`);
      for (const name of used) {
        assert.ok(definedTokens.has(name), `${rel} references undefined token ${name}`);
      }
    }
  }
  for (const rel of [
    "ui/Dialog.tsx",
    "ui/WorkDetailDrawer.tsx",
    "ui/WorksWorkspace.tsx",
  ]) {
    assert.match(source(rel), /from "lucide-react"/, `${rel} must use lucide-react icons`);
  }
});

test("Finder keeps tokenized file hits already matched by creator-library-search", async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "md-finder-search-"));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  await fsp.writeFile(path.join(dir, "街角笔记.md"), "# 街角\n雨天的街角有反光，适合练习三分构图。", "utf8");
  const doc: LibraryDoc = {
    version: 1,
    folders: [{
      id: "fl_1", name: "素材库", path: dir, addedAt: "2026-12-21T00:00:00.000Z",
      readOnly: true, organize: false,
    }],
    notes: {},
    files: {},
    alerts: {},
  };
  const query = "雨天街角";
  const result = await searchLibrary(doc, query);
  assert.equal(result.hits.length, 1, "bigram tokenization should match the file");
  const hit = result.hits[0]!;
  assert.equal(hit.name, "街角笔记.md");
  assert.equal("雨天的街角有反光，适合练习三分构图。".includes(query), false);
  assert.equal(hit.folderId, "fl_1");
  assert.equal(hit.relPath, "街角笔记.md");
  const dialog = source("ui/drawers/FinderModal.tsx");
  assert.match(dialog, /hit\.name/);
  assert.match(dialog, /hit\.folderName/);
  assert.match(dialog, /hit\.relPath/);
  assert.match(dialog, /requestSourceFocus\(\{ kind: "file", folderId: hit\.folderId, relPath: hit\.relPath \}\)/);
});

test("Clean-slate works workspace accounts for bilingual and legacy filters", () => {
  const works = source("ui/WorksWorkspace.tsx");
  const filters = [...works.matchAll(/\{ id: "(all|bilingual|legacy)", label: "([^"]+)" \}/g)];
  assert.deepEqual(filters.map((match) => match[1]), ["all", "bilingual", "legacy"]);
  assert.deepEqual(filters.map((match) => match[2]), ["全部", "双语版本", "图文视频"]);
  assert.match(works, /filter === "all" \|\| filter === "bilingual"/);
  assert.match(works, /filter === "all" \|\| filter === "legacy"/);
  assert.match(works, /describeBilingual/);
  assert.match(works, /describeLegacy/);
  assert.match(works, /aria-label="搜索作品"/);
  assert.match(works, /setDrawer\("workDetail"\)/);
  assert.match(works, /useWorkFavorites/);
  assert.match(works, /accountKey/);
  assert.match(source("ui/work-prefs.ts"), /mediadesk\.work-favorites/);
});

test("Craft Floor: finder dialog, works page and smoke wiring expose the required affordances", () => {
  const dialog = source("ui/drawers/FinderModal.tsx");
  assert.match(dialog, /isComposing/);
  assert.match(dialog, /event\.key === "Enter"/);
  assert.match(dialog, /op: "search",\s*\n\s*query: needle/);
  assert.match(dialog, /"bilingual-list"|useAppStore\(\(state\) => state\.bilingualList\)/);
  assert.match(dialog, /accountKey/);

  const works = source("ui/WorksWorkspace.tsx");
  assert.match(works, /work-row/);
  assert.match(works, /作品/);
  assert.match(works, /审核与分发/);
  assert.match(works, /收藏/);
  assert.match(source("ui/WorkDetailDrawer.tsx"), /进入创作编辑/);
  assert.match(source("ui/WorkDetailDrawer.tsx"), /loadWorkForDelivery/);

  const e2e = fs.readFileSync(path.join(ROOT, "scripts/smoke-e2e.sh"), "utf8");
  assert.match(e2e, /node scripts\/smoke-finder-works\.mjs/);
  const smoke = fs.readFileSync(path.join(ROOT, "scripts/smoke-finder-works.mjs"), "utf8");
  assert.match(smoke, /P6_SCREENSHOT_DIR/);
  assert.match(smoke, /aria-label="全局关键词"/);
  assert.ok(smoke.split("\n").length <= 400, "smoke-finder-works.mjs exceeds 400 LOC");
});
