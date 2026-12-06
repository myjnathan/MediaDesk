import assert from "node:assert/strict";
import test from "node:test";
import {
  applyParagraphHunks,
  diffParagraphs,
  splitParagraphs,
} from "../packages/core/src/studio/diff.ts";
import {
  buildEditMessages,
  buildEditPrompt,
  normalizeEditHistory,
} from "../packages/core/src/studio/edit-session.ts";

test("splitParagraphs keeps prose blocks and drops blank separators", () => {
  assert.deepEqual(splitParagraphs("# 标题\n\n第一段。\n\n\n- 条目一\n- 条目二\n"), [
    "# 标题",
    "第一段。",
    "- 条目一\n- 条目二",
  ]);
  assert.deepEqual(splitParagraphs("   \n\n  "), []);
});

test("diffParagraphs reports replace, insert and delete hunks", () => {
  const replaced = diffParagraphs("标题\n\n第一段。\n\n第三段。", "标题\n\n第一段（新）。\n\n第三段。");
  assert.equal(replaced.length, 1);
  assert.equal(replaced[0]!.kind, "replace");
  assert.equal(replaced[0]!.oldStart, 1);
  assert.deepEqual(replaced[0]!.oldLines, ["第一段。"]);
  assert.deepEqual(replaced[0]!.newLines, ["第一段（新）。"]);

  const inserted = diffParagraphs("标题\n\n第一段。", "标题\n\n第一段。\n\n新增段落。");
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0]!.kind, "insert");
  assert.deepEqual(inserted[0]!.oldLines, []);
  assert.deepEqual(inserted[0]!.newLines, ["新增段落。"]);

  const deleted = diffParagraphs("标题\n\n第一段。\n\n第三段。", "标题\n\n第三段。");
  assert.equal(deleted.length, 1);
  assert.equal(deleted[0]!.kind, "delete");
  assert.deepEqual(deleted[0]!.oldLines, ["第一段。"]);
  assert.deepEqual(deleted[0]!.newLines, []);

  assert.deepEqual(diffParagraphs("同一段。", "同一段。"), []);
});

test("applyParagraphHunks applies only accepted hunks and keeps unrelated prose", () => {
  const original = "# 标题\n\n第一段。\n\n第二段。\n\n第三段。";
  const revised = "# 标题\n\n第一段（新）。\n\n第二段。\n\n第三段（新）。";
  const hunks = diffParagraphs(original, revised);
  assert.equal(hunks.length, 2);

  const onlyFirst = applyParagraphHunks(original, hunks, [hunks[0]!.id]);
  assert.equal(onlyFirst, "# 标题\n\n第一段（新）。\n\n第二段。\n\n第三段。");

  const onlySecond = applyParagraphHunks(original, hunks, [hunks[1]!.id]);
  assert.equal(onlySecond, "# 标题\n\n第一段。\n\n第二段。\n\n第三段（新）。");

  assert.equal(applyParagraphHunks(original, hunks, []), original);
  assert.equal(
    applyParagraphHunks(original, hunks, hunks.map((hunk) => hunk.id)),
    revised,
  );
});

test("applyParagraphHunks supports inserts and deletes without touching neighbours", () => {
  const original = "A。\n\nB。";
  const inserted = diffParagraphs(original, "A。\n\n新增。\n\nB。");
  assert.equal(applyParagraphHunks(original, inserted, [inserted[0]!.id]), "A。\n\n新增。\n\nB。");
  assert.equal(applyParagraphHunks(original, inserted, []), original);

  const deleted = diffParagraphs(original, "B。");
  assert.equal(applyParagraphHunks(original, deleted, [deleted[0]!.id]), "B。");
  assert.equal(applyParagraphHunks(original, deleted, []), original);
});

test("applyParagraphHunks rejects stale hunks that no longer match the source", () => {
  const hunks = diffParagraphs("第一段。\n\n第二段。", "第一段（新）。\n\n第二段。");
  assert.throws(() => applyParagraphHunks("完全不同的正文。", hunks, [hunks[0]!.id]));
});

test("normalizeEditHistory keeps the most recent valid turns and caps content", () => {
  const turns = Array.from({ length: 20 }, (_, index) => ({
    role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
    content: `第 ${index} 轮`,
  }));
  const normalized = normalizeEditHistory(turns);
  assert.equal(normalized.length, 12);
  assert.equal(normalized[0]!.content, "第 8 轮");
  assert.equal(normalized.at(-1)!.content, "第 19 轮");

  const capped = normalizeEditHistory([{ role: "user", content: "字".repeat(9000) }]);
  assert.ok(capped[0]!.content.length <= 4001);

  assert.deepEqual(
    normalizeEditHistory([
      { role: "system" as unknown as "user", content: "x" },
      { role: "user", content: "   " },
      { role: "assistant", content: "保留" },
    ]),
    [{ role: "assistant", content: "保留" }],
  );
  assert.deepEqual(normalizeEditHistory(undefined), []);
});

test("buildEditPrompt appends dialogue history before the latest request", () => {
  const prompt = buildEditPrompt({
    styleMarkdown: "",
    draftMarkdown: "# 标题\n\n正文",
    message: "再简洁一点",
    history: [
      { role: "user", content: "把第一段改短" },
      { role: "assistant", content: "已改好第一段" },
    ],
  });
  assert.ok(prompt.includes("【对话历史】"));
  assert.ok(prompt.includes("用户：把第一段改短"));
  assert.ok(prompt.includes("助手：已改好第一段"));
  assert.ok(prompt.indexOf("【对话历史】") < prompt.indexOf("【修改要求】"));
  assert.ok(prompt.includes("【修改要求】\n再简洁一点"));
});

test("buildEditMessages produces a real multi-turn system/user/assistant sequence", () => {
  const messages = buildEditMessages({
    styleMarkdown: "克制",
    draftMarkdown: "# 标题\n\n正文",
    selection: "正文",
    message: "请改成三段",
    history: [
      { role: "user", content: "先改标题" },
      { role: "assistant", content: "标题已改" },
    ],
  });
  assert.equal(messages.length, 5);
  assert.equal(messages[0]!.role, "system");
  assert.ok(messages[0]!.content.includes("Markdown"));
  assert.equal(messages[1]!.role, "user");
  assert.ok(messages[1]!.content.includes("【当前草稿】"));
  assert.ok(messages[1]!.content.includes("【选段】"));
  assert.deepEqual(messages[2], { role: "user", content: "先改标题" });
  assert.deepEqual(messages[3], { role: "assistant", content: "标题已改" });
  assert.equal(messages[4]!.role, "user");
  assert.equal(messages[4]!.content, "请改成三段");
});
