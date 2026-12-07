import assert from "node:assert/strict";
import test from "node:test";
import { diffParagraphs } from "../packages/core/src/studio/diff.ts";
import {
  VersionHistoryStore,
  captureSnapshot,
  clampRetention,
  hashMarkdown,
  isHistorySource,
  listVersions,
  planRestore,
  previewVersion,
  type VersionSnapshot,
} from "../packages/core/src/history/index.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

const CLOCK = new Date("2026-12-07T10:00:00.000Z");
const DRAFT_ID = "draft_history_unit";

function capture(
  existing: readonly VersionSnapshot[],
  markdown: string,
  options: {
    source?: VersionSnapshot["source"];
    now?: Date;
    force?: boolean;
    retention?: { countCap?: number; ageCapDays?: number };
  } = {},
) {
  return captureSnapshot(existing, {
    draftId: DRAFT_ID,
    title: "版本标题",
    markdown,
    source: options.source ?? "manual-save",
    now: options.now ?? CLOCK,
    force: options.force,
    retention: options.retention,
  });
}

test("captureSnapshot hashes content and dedupes identical markdown within a draft", () => {
  const first = capture([], "# 一\n\n第一段。");
  assert.ok(first.snapshot);
  assert.equal(first.snapshot!.source, "manual-save");
  assert.equal(first.snapshot!.contentHash, hashMarkdown("# 一\n\n第一段。"));
  assert.match(first.snapshot!.contentHash, /^[a-f0-9]{64}$/);
  assert.equal(first.snapshot!.draftId, DRAFT_ID);
  assert.ok(first.snapshot!.wordCount > 0);

  const second = capture(first.versions, "# 一\n\n第一段。");
  assert.equal(second.snapshot, null);
  assert.equal(second.versions.length, 1);
});

test("captureSnapshot returns entries newest-first", () => {
  let versions: VersionSnapshot[] = [];
  for (const [index, markdown] of ["# 一", "# 二", "# 三"].entries()) {
    versions = capture(versions, markdown, {
      now: new Date(CLOCK.getTime() + index * 1000),
    }).versions;
  }
  assert.deepEqual(
    versions.map((version) => version.markdown),
    ["# 三", "# 二", "# 一"],
  );
  assert.deepEqual(
    listVersions(versions, DRAFT_ID).map((version) => version.markdown),
    ["# 三", "# 二", "# 一"],
  );
});

test("captureSnapshot prunes to the count cap without deleting the newest", () => {
  let versions: VersionSnapshot[] = [];
  for (const [index, markdown] of ["# 一", "# 二", "# 三", "# 四"].entries()) {
    versions = capture(versions, markdown, {
      now: new Date(CLOCK.getTime() + index * 1000),
      retention: { countCap: 2, ageCapDays: 30 },
    }).versions;
  }
  assert.deepEqual(
    versions.map((version) => version.markdown),
    ["# 四", "# 三"],
  );
});

test("captureSnapshot prunes by age but never deletes the newest snapshot", () => {
  const old = new Date("2026-01-01T00:00:00.000Z");
  const aged = capture([], "# 很旧", { now: old, retention: { countCap: 10, ageCapDays: 30 } });
  const next = capture(aged.versions, "# 全新", {
    now: CLOCK,
    retention: { countCap: 10, ageCapDays: 30 },
  });
  assert.deepEqual(
    next.versions.map((version) => version.markdown),
    ["# 全新"],
  );

  // Even when the newest snapshot is itself older than the age cutoff it survives.
  const onlyOld = capture([], "# 很旧", {
    now: old,
    retention: { countCap: 10, ageCapDays: 1 },
  });
  assert.equal(onlyOld.versions.length, 1);
  assert.equal(onlyOld.versions[0]!.markdown, "# 很旧");
});

test("clampRetention keeps the retention policy inside safe bounds", () => {
  assert.deepEqual(clampRetention({ countCap: 0, ageCapDays: 10_000 }), {
    countCap: 1,
    ageCapDays: 3650,
  });
  assert.deepEqual(clampRetention({ countCap: 5, ageCapDays: 0 }), {
    countCap: 5,
    ageCapDays: 1,
  });
});

test("every documented source label is accepted", () => {
  for (const source of ["manual-save", "pre-ai-apply", "restore-checkpoint", "manual-checkpoint"]) {
    assert.equal(isHistorySource(source), true);
  }
  assert.equal(isHistorySource("other"), false);
});

test("planRestore persists a restore checkpoint before saving the selected version", async () => {
  const snapshot = capture([], "# 旧版\n\n旧版正文。").snapshot!;
  const order: string[] = [];
  let saved: { title: string; markdown: string } | null = null;
  const result = await planRestore([snapshot], {
    draftId: DRAFT_ID,
    snapshotId: snapshot.id,
    currentTitle: "当前标题",
    currentMarkdown: "# 当前\n\n当前正文。",
    now: CLOCK,
    persist: (versions) => {
      order.push(`persist:${versions[0]!.source}`);
    },
    save: (patch) => {
      saved = patch;
      order.push(`save:${patch.title}`);
    },
  });

  assert.equal(result.ok, true);
  assert.equal(result.ok && result.status, "restored");
  assert.deepEqual(order, ["persist:restore-checkpoint", "save:版本标题"]);
  assert.equal(result.ok && result.status === "restored" && result.checkpoint.markdown, "# 当前\n\n当前正文。");
  assert.equal(result.ok && result.status === "restored" && result.checkpoint.source, "restore-checkpoint");
  assert.deepEqual(saved, { title: "版本标题", markdown: "# 旧版\n\n旧版正文。" });
});

test("planRestore returns NO_CHANGE for identical content without writing storage", async () => {
  const snapshot = capture([], "# 相同\n\n相同正文。").snapshot!;
  let persisted = false;
  let saved = false;
  const result = await planRestore([snapshot], {
    draftId: DRAFT_ID,
    snapshotId: snapshot.id,
    currentTitle: "当前标题",
    currentMarkdown: "# 相同\n\n相同正文。",
    now: CLOCK,
    persist: () => {
      persisted = true;
    },
    save: () => {
      saved = true;
    },
  });

  assert.equal(result.ok, true);
  assert.equal(result.ok && result.status, "no-change");
  assert.equal(persisted, false);
  assert.equal(saved, false);
});

test("previewVersion diffs the selected version against the current draft", () => {
  const snapshot = capture([], "# 旧标题\n\n保留段落。\n\n旧版独有段落。").snapshot!;
  const preview = previewVersion([snapshot], {
    draftId: DRAFT_ID,
    snapshotId: snapshot.id,
    currentMarkdown: "# 新标题\n\n保留段落。\n\n新版独有段落。",
  });

  assert.equal(preview.ok, true);
  if (!preview.ok) return;
  const removed = preview.hunks.flatMap((hunk) => hunk.oldLines);
  const added = preview.hunks.flatMap((hunk) => hunk.newLines);
  assert.ok(removed.includes("旧版独有段落。"));
  assert.ok(!removed.includes("新版独有段落。"));
  assert.ok(added.includes("新版独有段落。"));
  assert.ok(!added.includes("旧版独有段落。"));
});

test("previewVersion rejects missing and cross-draft snapshot ids", () => {
  const snapshot = capture([], "# 正文").snapshot!;
  const crossDraft = previewVersion([snapshot], {
    draftId: "draft_other",
    snapshotId: snapshot.id,
    currentMarkdown: "# 别的",
  });
  assert.equal(crossDraft.ok, false);
  assert.equal(!crossDraft.ok && crossDraft.code, "NOT_FOUND");

  const missing = previewVersion([snapshot], {
    draftId: DRAFT_ID,
    snapshotId: "snap_missing",
    currentMarkdown: "# 别的",
  });
  assert.equal(missing.ok, false);
  assert.equal(!missing.ok && missing.code, "NOT_FOUND");

  const invalid = previewVersion([snapshot], {
    draftId: "",
    snapshotId: snapshot.id,
    currentMarkdown: "# 别的",
  });
  assert.equal(invalid.ok, false);
  assert.equal(!invalid.ok && invalid.code, "INVALID_PAYLOAD");
});

test("VersionHistoryStore persists snapshots through StorageDriver", async () => {
  const storage = new MemoryStorageDriver();
  const store = new VersionHistoryStore({ storage, now: () => CLOCK });
  const first = await store.capture({
    draftId: DRAFT_ID,
    title: "标题",
    markdown: "# 一\n\n正文。",
    source: "manual-save",
  });
  assert.ok(first.snapshot);
  assert.ok(await storage.exists(`history/${DRAFT_ID}.json`));

  const reopened = new VersionHistoryStore({ storage, now: () => CLOCK });
  const versions = await reopened.list(DRAFT_ID);
  assert.equal(versions.length, 1);
  assert.equal(versions[0]!.markdown, "# 一\n\n正文。");

  const restored = await reopened.restore({
    draftId: DRAFT_ID,
    snapshotId: versions[0]!.id,
    currentTitle: "新标题",
    currentMarkdown: "# 二\n\n新正文。",
    save: async () => undefined,
  });
  assert.equal(restored.ok && restored.status, "restored");
  const after = await reopened.list(DRAFT_ID);
  assert.equal(after[0]!.source, "restore-checkpoint");
  assert.equal(after[0]!.markdown, "# 二\n\n新正文。");
});

test("studio:edit save and studio:apply-diff capture history without draft push", async () => {
  const harness = await makeStudioHarness({ draftMarkdown: "# 导入正文\n\n原始段落。" });
  const saved = await harness.handlers["studio:edit"]({
    draftId: harness.draftId,
    action: "save",
    title: "版本测试",
    markdown: "# 第一版\n\n第一段。",
  });
  assert.equal(saved.ok, true);

  const second = await harness.handlers["studio:edit"]({
    draftId: harness.draftId,
    action: "save",
    title: "版本测试",
    markdown: "# 第二版\n\n第二段。",
  });
  assert.equal(second.ok, true);

  const listed = await harness.handlers["studio:history-list"]({ draftId: harness.draftId });
  assert.equal(listed.ok, true);
  if (!listed.ok) return;
  const versions = (listed.data as { versions: { source: string; wordCount: number }[] }).versions;
  assert.equal(versions.length, 2);
  assert.equal(versions[0]!.source, "manual-save");

  // Pre-AI capture: apply a diff over an imported draft that has no manual snapshot yet.
  const imported = await makeStudioHarness({ draftMarkdown: "# 导入正文\n\n原始段落。" });
  const base = "# 导入正文\n\n原始段落。";
  const proposed = "# 导入正文\n\n改写段落。";
  const hunks = diffParagraphs(base, proposed);
  const applied = await imported.handlers["studio:apply-diff"]({
    draftId: imported.draftId,
    baseContent: base,
    proposedContent: proposed,
    acceptedHunkIds: hunks.map((hunk) => hunk.id),
  });
  assert.equal(applied.ok, true);
  const afterApply = await imported.handlers["studio:history-list"]({ draftId: imported.draftId });
  assert.equal(afterApply.ok, true);
  if (!afterApply.ok) return;
  const afterVersions = (
    afterApply.data as { versions: { source: string; wordCount: number }[] }
  ).versions;
  assert.equal(afterVersions.length, 1);
  assert.equal(afterVersions[0]!.source, "pre-ai-apply");
  assert.equal(imported.pushes.length, 0);
  assert.equal(harness.pushes.length, 0);
});
