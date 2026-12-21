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
  accountKeyOf,
  buildFinderGroups,
  FINDER_SETTINGS,
  finderReducer,
  firstFinderEntry,
  initialFinderState,
  isStaleResult,
  normalizeFinderQuery,
  type FinderFileRow,
  type FinderIndex,
} from "../apps/desktop/src/renderer-react/story/finder-model.ts";
import {
  consumeFinderFocus,
  requestFinderFocus,
  subscribeFinderFocus,
  takeFinderFocus,
} from "../apps/desktop/src/renderer-react/story/finder-focus.ts";
import {
  approvalLabel,
  bilingualItems,
  handoffSummary,
  platformRevisions,
  revokedCitationFolders,
  standardItems,
  WORKS_FILTERS,
  workKindBadges,
  worksEmptyVisible,
} from "../apps/desktop/src/renderer-react/components/works-filter.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const RENDERER = path.join(ROOT, "apps/desktop/src/renderer-react");
const RAW_COLOR = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b|\b(?:rgba?|hsla?)\s*\(/i;
const ORANGE = /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b/i;
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F02F}]/u;

function source(relative: string): string {
  return fs.readFileSync(path.join(RENDERER, relative), "utf8");
}

const INDEX: FinderIndex = {
  works: [
    { id: "1700000000000-aaa", title: "雨天手机摄影避坑", article: false, video: true, count: 4 },
    { id: "1700000000001-bbb", title: "山水散文长文", article: true, video: false, count: 1 },
  ],
  bilingual: [
    { id: "bl-1", goal: "周末散步双语", xhsTitle: "周末散步图文", xhsRevision: 2, xText: "Weekend walk notes", xRevision: 3 },
  ],
  files: [
    {
      folderId: "fl_1", folderName: "素材库", relPath: "外景/湖面.txt", name: "湖面.txt",
      excerpt: "清晨的湖面有薄雾。", note: "雾景参考",
    },
  ],
  wikis: [
    { id: "wk_1", title: "雨雾题材", overview: "已关联 1 份依据", manualOpinion: "只写现场经验" },
  ],
  tasks: [
    { id: "schedule:s1", title: "周末散步提醒", detail: "排期提醒 · 小红书" },
    { id: "delegate:d1", title: "雨雾题材后台委托", detail: "后台委托 · 已暂停 · X" },
  ],
};

test("Finder groups filter works, bilingual, sources, wiki, tasks and settings by keyword", () => {
  const bilingualHits = buildFinderGroups(INDEX, "双语");
  assert.equal(bilingualHits.length, 1);
  assert.equal(bilingualHits[0]!.name, "作品");
  assert.equal(bilingualHits[0]!.items[0]!.kind, "bilingual");
  assert.deepEqual(bilingualHits[0]!.items[0]!.target, { kind: "bilingual", id: "bl-1" });

  const sourceHits = buildFinderGroups(INDEX, "薄雾");
  assert.equal(sourceHits[0]!.name, "资料与 Wiki");
  const kinds = sourceHits[0]!.items.map((item) => item.kind);
  assert.ok(kinds.includes("file"));
  assert.deepEqual(sourceHits[0]!.items[0]!.target, { kind: "source", folderId: "fl_1", relPath: "外景/湖面.txt" });

  const wikiHits = buildFinderGroups(INDEX, "现场经验");
  assert.equal(wikiHits[0]!.items[0]!.kind, "wiki");
  assert.deepEqual(wikiHits[0]!.items[0]!.target, { kind: "wiki", topicId: "wk_1" });

  const taskHits = buildFinderGroups(INDEX, "提醒");
  assert.equal(taskHits[0]!.name, "任务与排期");
  assert.deepEqual(taskHits[0]!.items[0]!.target, { kind: "tab", tab: "schedule" });

  const settingHits = buildFinderGroups(INDEX, "api");
  assert.equal(settingHits[0]!.name, "设置");
  assert.deepEqual(settingHits[0]!.items[0]!.target, { kind: "settings", section: "ai" });

  const workHits = buildFinderGroups(INDEX, "散文");
  assert.equal(workHits[0]!.items[0]!.kind, "work");
  assert.deepEqual(workHits[0]!.items[0]!.target, { kind: "work", id: "1700000000001-bbb" });
  assert.match(workHits[0]!.items[0]!.detail, /文章/);
});

test("Finder query normalization, empty query limits and first-result selection", () => {
  assert.equal(normalizeFinderQuery("  API  "), "api");
  assert.equal(buildFinderGroups(INDEX, "不存在的内容").length, 0);
  const groups = buildFinderGroups(INDEX, "");
  assert.equal(groups.find((group) => group.name === "设置")!.items.length, FINDER_SETTINGS.length);
  assert.equal(groups.find((group) => group.name === "作品")!.items.length, 3);
  const first = firstFinderEntry(groups);
  assert.equal(first?.kind, "work");
  assert.equal(firstFinderEntry([]), null);
});

test("Finder session reducer clears query and closes on creator identity switch (A07)", () => {
  assert.equal(accountKeyOf(null), "default");
  assert.equal(accountKeyOf(undefined), "default");
  assert.equal(accountKeyOf("acc_a"), "acc_a");

  let state = initialFinderState("acc_a");
  state = finderReducer(state, { type: "open", accountKey: "acc_a" });
  state = finderReducer(state, { type: "query", value: "雨雾" });
  assert.deepEqual(state, { open: true, query: "雨雾", accountKey: "acc_a" });

  const closed = finderReducer(state, { type: "account", accountKey: "acc_b" });
  assert.deepEqual(closed, { open: false, query: "", accountKey: "acc_b" });
  assert.equal(isStaleResult("acc_a", "acc_b"), true);
  assert.equal(isStaleResult("acc_b", "acc_b"), false);

  let reopened = finderReducer(closed, { type: "open", accountKey: "acc_b" });
  assert.equal(reopened.open, true);
  assert.equal(reopened.query, "");
  reopened = finderReducer(reopened, { type: "query", value: "abc" });
  assert.deepEqual(finderReducer(reopened, { type: "close" }), { open: false, query: "", accountKey: "acc_b" });
  assert.deepEqual(finderReducer(closed, { type: "close" }), closed);
});

test("Finder focus bus rejects stale identity and falls back without a DOM", () => {
  requestFinderFocus({ kind: "work", id: "w1", accountKey: "acc_a" });
  assert.equal(takeFinderFocus("work", "acc_b"), null, "other identity must not consume pending focus");
  requestFinderFocus({ kind: "wiki", topicId: "wk_1", accountKey: "acc_b" });
  const focus = takeFinderFocus("wiki", "acc_b");
  assert.deepEqual(focus, { kind: "wiki", topicId: "wk_1", accountKey: "acc_b" });
  assert.equal(takeFinderFocus("wiki", "acc_b"), null);
  consumeFinderFocus({ kind: "work", id: "w2", accountKey: "acc_b" });
  const unsubscribe = subscribeFinderFocus(() => undefined);
  assert.equal(typeof unsubscribe, "function");
  unsubscribe();
});

test("Unified works filters separate standard and bilingual works", () => {
  assert.deepEqual(WORKS_FILTERS.map((item) => item.label), ["全部", "图文视频", "双语版本"]);
  const works = [
    { id: "w1", title: "雨天手机摄影" },
    { id: "w2", title: "山水散文" },
  ];
  assert.equal(standardItems("all", works, "").length, 2);
  assert.equal(standardItems("media", works, "").length, 2);
  assert.equal(standardItems("bilingual", works, "").length, 0);
  assert.equal(standardItems("all", works, "雨天").length, 1);

  const docs = [
    {
      id: "bl-1", goal: "周末散步", updatedAt: "2026-12-21T00:00:00.000Z",
      xhs: { title: "周末散步图文", revision: 1, approval: "approved" as const, cards: 4 },
      x: { text: "Weekend walk", revision: 2, approval: "unapproved" as const, posts: 1 },
    },
  ];
  assert.equal(bilingualItems("all", docs, "").length, 1);
  assert.equal(bilingualItems("media", docs, "").length, 0);
  assert.equal(bilingualItems("bilingual", docs, "周末").length, 1);
  assert.equal(bilingualItems("bilingual", docs, "weekend").length, 1);
  assert.equal(bilingualItems("all", docs, "不存在").length, 0);
});

test("Works metadata badges cover 图文 / 短片 / 文章, revoked citations and handoff journal", () => {
  assert.deepEqual(workKindBadges({ video: true, count: 4 }), ["图文", "短片"]);
  assert.deepEqual(workKindBadges({ video: true, count: 1 }), ["短片"]);
  assert.deepEqual(workKindBadges({ article: true, count: 1 }), ["文章"]);
  assert.deepEqual(workKindBadges({ count: 4 }), ["图文"]);

  const notice = "授权文件夹《素材库》 · 外景/湖面.txt\n授权文件夹《旧资料》 · 笔记.md";
  assert.deepEqual(revokedCitationFolders(notice, ["素材库"]), ["旧资料"]);
  assert.deepEqual(revokedCitationFolders(notice, ["素材库", "旧资料"]), []);
  assert.deepEqual(revokedCitationFolders("", ["素材库"]), []);
  assert.deepEqual(revokedCitationFolders(notice, null), []);

  assert.equal(approvalLabel("approved"), "已核对");
  assert.equal(approvalLabel("unapproved"), "待核对");
  assert.equal(platformRevisions({ xhs: { revision: 3 }, x: { revision: 2 } }), "小红书 v3 · X v2");

  assert.deepEqual(handoffSummary(null), { label: "模拟交接 · 未开始", tone: "muted" });
  assert.deepEqual(handoffSummary({ schemaVersion: 1, targets: {} }), { label: "模拟交接 0/2", tone: "muted" });
  const record = (state: "idle" | "pending" | "rejected" | "done", target: "xiaohongshu-cn" | "x-en") => ({
    target, state, revision: 1, version: "v1", digest: "a".repeat(64), attempts: 1,
    at: "2026-12-21T00:00:00.000Z", message: "",
  });
  assert.deepEqual(
    handoffSummary({ schemaVersion: 1, targets: { "xiaohongshu-cn": record("done", "xiaohongshu-cn") } }),
    { label: "模拟交接 1/2", tone: "muted" },
  );
  assert.deepEqual(
    handoffSummary({
      schemaVersion: 1,
      targets: {
        "xiaohongshu-cn": record("done", "xiaohongshu-cn"),
        "x-en": record("rejected", "x-en"),
      },
    }),
    { label: "模拟交接 1/2 · 待恢复", tone: "warn" },
  );
  assert.deepEqual(
    handoffSummary({
      schemaVersion: 1,
      targets: {
        "xiaohongshu-cn": record("done", "xiaohongshu-cn"),
        "x-en": record("done", "x-en"),
      },
    }),
    { label: "模拟交接 2/2 完成", tone: "ok" },
  );
});

test("Craft Floor: new and modified studio files stay token-only, icon-only and within LOC budget", () => {
  const files = [
    "story/finder-model.ts",
    "story/finder-focus.ts",
    "story/StudioFinderDialog.tsx",
    "story/finder.css",
    "story/Studio.tsx",
    "components/works-filter.ts",
    "components/BilingualWorkList.tsx",
    "components/WorkShelf.tsx",
    "panes/LibraryPane.tsx",
    "panes/SourcesPane.tsx",
    "panes/WikiPanel.tsx",
    "panes/source-focus.ts",
  ];
  const tokens = fs.readFileSync(path.join(ROOT, "apps/desktop/src/renderer/design-tokens.css"), "utf8");
  const definedTokens = new Set([...tokens.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((match) => match[1]));
  for (const rel of files) {
    const file = path.join(RENDERER, rel);
    assert.equal(fs.existsSync(file), true, `missing ${rel}`);
    const text = fs.readFileSync(file, "utf8");
    assert.equal(RAW_COLOR.test(text), false, `${rel} contains a raw color`);
    assert.equal(ORANGE.test(text), false, `${rel} contains banned orange`);
    assert.equal(EMOJI.test(text), false, `${rel} contains an emoji glyph`);
    assert.ok(text.split("\n").length <= 400, `${rel} exceeds 400 LOC`);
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
    "story/StudioFinderDialog.tsx",
    "story/Studio.tsx",
    "components/BilingualWorkList.tsx",
    "components/WorkShelf.tsx",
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
  const files: FinderFileRow[] = result.hits.map((row) => ({
    folderId: row.folderId,
    folderName: row.folderName,
    relPath: row.relPath,
    name: row.name,
    excerpt: row.excerpt,
    note: row.note,
    matched: true,
  }));
  const groups = buildFinderGroups({ ...INDEX, files }, query);
  const sources = groups.find((group) => group.name === "资料与 Wiki");
  assert.ok(sources, "pre-matched file hits stay visible in Finder");
  assert.ok(sources.items.some((item) => item.id === "file:fl_1/街角笔记.md"));
  const strict = buildFinderGroups(
    { ...INDEX, files: files.map((row) => ({ ...row, matched: false })) },
    query,
  );
  assert.equal(strict.some((group) => group.name === "资料与 Wiki"), false);
});

test("WorkShelf empty message accounts for bilingual-only search hits", () => {
  assert.equal(worksEmptyVisible("all", 0, 1), false);
  assert.equal(worksEmptyVisible("all", 0, 0), true);
  assert.equal(worksEmptyVisible("all", 1, 0), false);
  assert.equal(worksEmptyVisible("media", 0, 1), true);
  assert.equal(worksEmptyVisible("bilingual", 0, 1), false);

  const docs = [{
    id: "bl-1", goal: "雨雾题材", updatedAt: "2026-12-21T00:00:00.000Z",
    xhs: { title: "雨天手机摄影避坑", revision: 1, approval: "approved" as const, cards: 4 },
    x: { text: "Rainy street framing notes", revision: 1, approval: "unapproved" as const, posts: 1 },
  }];
  const standards = standardItems("all", [{ id: "w1", title: "历史引用作品" }], "避坑");
  const bilingual = bilingualItems("all", docs, "避坑");
  assert.equal(standards.length, 0);
  assert.equal(bilingual.length, 1);
  assert.equal(worksEmptyVisible("all", standards.length, bilingual.length), false);
});

test("Craft Floor: Finder dialog, works shelf and smoke wiring expose the required affordances", () => {
  const studio = source("story/Studio.tsx");
  assert.match(studio, /from "lucide-react"/);
  assert.match(studio, /StudioFinderDialog/);
  assert.match(studio, /studio-finder-button/);
  assert.match(studio, /aria-keyshortcuts="Meta\+K Control\+K"/);
  assert.match(studio, /event\.key\.toLowerCase\(\) === "k"/);
  assert.match(studio, /event\.preventDefault\(\)/);

  const dialog = source("story/StudioFinderDialog.tsx");
  assert.match(dialog, /createPortal/);
  assert.match(dialog, /isComposing/);
  assert.match(dialog, /event\.key === "Escape"/);
  assert.match(dialog, /onClick=\{\(event\) => \{ if \(event\.target === event\.currentTarget\) onClose\(\); \}\}/);
  assert.match(dialog, /\{ op: "search", query \}/);
  assert.match(dialog, /\{ op: "wiki-list" \}/);
  assert.match(dialog, /"bilingual-list"/);
  assert.match(dialog, /"schedule:local"/);
  assert.match(dialog, /delegate-list/);
  assert.match(dialog, /openAccountsSection/);
  assert.match(dialog, /dispatch\(\{ type: "account", accountKey \}\)/);
  assert.match(dialog, /isStaleResult\(owner, currentAccountKey\(\)\)/);

  const shelf = source("components/BilingualWorkList.tsx");
  assert.match(shelf, /"bilingual-changed"/);
  assert.match(shelf, /"bilingual-list"/);
  assert.match(shelf, /useBilingualStore\.getState\(\)\.open/);
  assert.match(shelf, /setActiveTab\("workshop"\)/);
  assert.match(shelf, /bilingual-deliver/);
  assert.match(shelf, /打开编辑/);
  assert.match(shelf, /onVisibleCount/);

  const pane = source("panes/LibraryPane.tsx");
  assert.match(pane, /WORKS_FILTERS/);
  assert.match(pane, /md-works-filter/);
  assert.match(source("components/WorkShelf.tsx"), /BilingualWorkList/);
  assert.match(source("components/WorkShelf.tsx"), /workKindBadges/);
  assert.match(source("components/WorkShelf.tsx"), /worksEmptyVisible/);
  assert.match(source("panes/SchedulePane.tsx"), /useCreatorAccountStore/);
  assert.match(source("panes/SchedulePane.tsx"), /accountKey/);

  const e2e = fs.readFileSync(path.join(ROOT, "scripts/smoke-e2e.sh"), "utf8");
  assert.match(e2e, /node scripts\/smoke-finder-works\.mjs/);
  const smoke = fs.readFileSync(path.join(ROOT, "scripts/smoke-finder-works.mjs"), "utf8");
  assert.match(smoke, /P6_SCREENSHOT_DIR/);
  assert.match(smoke, /data-finder-id\^="schedule:"/);
  assert.ok(smoke.split("\n").length <= 400, "smoke-finder-works.mjs exceeds 400 LOC");
});
