import assert from "node:assert/strict";
import test from "node:test";
import { buildChatPrompt } from "../apps/desktop/src/core/chat-prompt.ts";

test("buildChatPrompt is deterministic regardless of input order", () => {
  const input = {
    styleMarkdown: "# 风格\n保持简洁",
    briefings: [
      { summary: "旧简报", generatedAt: "2026-12-04T00:00:00.000Z" },
      { summary: "新简报", generatedAt: "2026-12-06T00:00:00.000Z" },
    ],
    snapshots: [
      { platform: "x", accountName: "x-account", followers: 10, viewsLast7d: 20 },
      { platform: "douyin", accountName: "douyin-account", followers: 30, viewsLast7d: 40 },
    ],
    drafts: [{ title: "草稿 B" }, { title: "草稿 A" }],
    message: "帮我写一个标题",
  };
  const prompt = buildChatPrompt(input);
  const reversed = buildChatPrompt({
    ...input,
    briefings: [...input.briefings].reverse(),
    snapshots: [...input.snapshots].reverse(),
    drafts: [...input.drafts].reverse(),
  });
  assert.equal(prompt, reversed);
  assert.ok(prompt.includes("# 风格"));
  assert.ok(prompt.includes("新简报"));
  assert.ok(prompt.includes("douyin-account"));
  assert.ok(prompt.includes("草稿 A"));
  assert.ok(prompt.endsWith("帮我写一个标题"));
});

test("buildChatPrompt truncates style, briefings, snapshots, and drafts", () => {
  const prompt = buildChatPrompt({
    styleMarkdown: "风".repeat(5000),
    briefings: Array.from({ length: 4 }, (_value, index) => ({
      summary: `${index}:${"简".repeat(3000)}`,
      generatedAt: `2026-12-0${index + 1}T00:00:00.000Z`,
    })),
    snapshots: Array.from({ length: 9 }, (_value, index) => ({
      platform: `p${index}`,
      accountName: `account-${index}`,
      followers: index,
      viewsLast7d: index,
    })),
    drafts: Array.from({ length: 14 }, (_value, index) => ({ title: `title-${index}` })),
    message: "hello",
  });

  assert.ok(!prompt.includes("风".repeat(4001)));
  assert.equal(prompt.split("简").length - 1 <= 2 * 2000, true);
  const draftLines = prompt.split("\n").filter((line) => /^\d+\. title-\d+$/.test(line));
  assert.equal(draftLines.length, 10);
  const snapshotLines = prompt.split("\n").filter((line) => /account-\d+/.test(line));
  assert.equal(snapshotLines.length, 5);
});

test("buildChatPrompt stays valid without any context", () => {
  const prompt = buildChatPrompt({ message: "今天写点什么？" });
  assert.ok(prompt.includes("(未提供 STYLE.md)"));
  assert.ok(prompt.includes("(暂无简报)"));
  assert.ok(prompt.includes("(暂无账号快照)"));
  assert.ok(prompt.includes("(暂无草稿)"));
  assert.ok(prompt.endsWith("今天写点什么？"));
  assert.equal(prompt, buildChatPrompt({ message: "今天写点什么？" }));
});
