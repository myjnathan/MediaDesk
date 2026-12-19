import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDraftCreateMessages,
  classifyChatDraftIntent,
  parseGeneratedDraft,
  routeChatTurn,
} from "../packages/core/src/agent/chat-draft-bridge.ts";
import { diffParagraphs } from "../packages/core/src/studio/diff.ts";
import { VersionHistoryStore } from "../packages/core/src/history/index.ts";
import type { StudioEditResponse } from "../apps/desktop/src/shared/ipc-contract.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

test("classifyChatDraftIntent detects explicit creation requests with platform and topic", () => {
  const first = classifyChatDraftIntent("帮我写一篇小红书图文，主题是周末在公园散步");
  assert.equal(first.kind, "create");
  if (first.kind !== "create") return;
  assert.equal(first.platform, "xiaohongshu");
  assert.equal(first.topic, "周末在公园散步");
  assert.equal(first.separate, false);

  const second = classifyChatDraftIntent("另写一篇关于雨天骑行的小红书");
  assert.equal(second.kind, "create");
  if (second.kind !== "create") return;
  assert.equal(second.platform, "xiaohongshu");
  assert.equal(second.topic, "雨天骑行");
  assert.equal(second.separate, true);

  const wechat = classifyChatDraftIntent("请帮我写一篇公众号文章，主题是远程工作的边界");
  assert.equal(wechat.kind, "create");
  if (wechat.kind !== "create") return;
  assert.equal(wechat.platform, "wechat-mp");
  assert.equal(wechat.topic, "远程工作的边界");
});

test("classifyChatDraftIntent keeps follow-up edits separate from ordinary questions", () => {
  assert.equal(classifyChatDraftIntent("把首段改得短一点").kind, "edit");
  assert.equal(classifyChatDraftIntent("帮我优化第二段，语气更口语").kind, "edit");
  assert.equal(classifyChatDraftIntent("把标题改得更有吸引力").kind, "edit");

  const questions = [
    "你好",
    "今天适合写什么？",
    "如何写一篇小红书笔记？",
    "先不要写一篇，聊聊思路",
    "这个标题怎么改？",
    "给我几个小红书选题建议",
    "不要改我的草稿，只说说标题建议",
    "总结一下这篇草稿的要点",
    "什么是爆款标题？",
  ];
  for (const question of questions) {
    assert.equal(classifyChatDraftIntent(question).kind, "question", question);
  }
});

test("routeChatTurn only rewrites selected draft for explicit edits in the workshop", () => {
  assert.equal(
    routeChatTurn({
      message: "帮我写一篇小红书图文，主题是周末在公园散步",
      selectedDraftId: "draft_old",
      activeTab: "workshop",
    }).route,
    "create",
  );
  assert.equal(
    routeChatTurn({
      message: "另写一篇关于雨天骑行的小红书",
      selectedDraftId: "draft_old",
      activeTab: "workshop",
    }).route,
    "create",
  );
  assert.equal(
    routeChatTurn({
      message: "把首段改得短一点",
      selectedDraftId: "draft_old",
      activeTab: "workshop",
    }).route,
    "rewrite",
  );
  assert.equal(
    routeChatTurn({
      message: "今天适合写什么？",
      selectedDraftId: "draft_old",
      activeTab: "workshop",
    }).route,
    "agent",
  );
  assert.equal(
    routeChatTurn({
      message: "把首段改得短一点",
      selectedDraftId: null,
      activeTab: "workshop",
    }).route,
    "agent",
  );
  assert.equal(
    routeChatTurn({
      message: "把首段改得短一点",
      selectedDraftId: "draft_old",
      activeTab: "today",
    }).route,
    "agent",
  );
  assert.equal(
    routeChatTurn({
      message: "把首段改得短一点",
      selectedDraftId: "draft_old",
      activeTab: "today",
      forceRewrite: true,
    }).route,
    "rewrite",
  );
  assert.equal(
    routeChatTurn({
      message: "帮我写一篇小红书图文，主题是周末在公园散步",
      selectedDraftId: "draft_old",
      activeTab: "workshop",
      forceAgent: true,
    }).route,
    "agent",
  );
});

test("buildDraftCreateMessages carries topic, platform guidance, style, and no-publish rules", () => {
  const messages = buildDraftCreateMessages({
    message: "帮我写一篇小红书图文，主题是周末在公园散步",
    topic: "周末在公园散步",
    platform: "xiaohongshu",
    styleMarkdown: "语气克制，短句为主。",
    history: [{ role: "user", content: "你好" }, { role: "assistant", content: "你好，想写点什么？" }],
  });
  assert.equal(messages[0]!.role, "system");
  assert.ok(messages[0]!.content.includes("绝不发布"));
  assert.ok(messages[0]!.content.includes("工具调用日志"));
  const user = messages.at(-1)!;
  assert.equal(user.role, "user");
  assert.ok(user.content.includes("周末在公园散步"));
  assert.ok(user.content.includes("小红书"));
  assert.ok(user.content.includes("语气克制，短句为主。"));
  assert.deepEqual(messages.slice(1, -1), [
    { role: "user", content: "你好" }, { role: "assistant", content: "你好，想写点什么？" },
  ]);
  assert.ok(!user.content.includes("你好，想写点什么？"));
});

test("parseGeneratedDraft strips explanations, reasoning and tool logs from persisted content", () => {
  const raw = [
    "思考过程：先想标题，再写正文。",
    "好的，以下是一篇关于周末在公园散步的小红书图文：",
    "```markdown",
    "# 周末公园散步：把一小时过成小旅行",
    "",
    "周末不想走远，就把附近的公园认真逛一遍。",
    "",
    "- 先绕湖走一圈，再找一张长椅坐十分钟。",
    "```",
    "如需调整语气，随时告诉我。",
  ].join("\n");
  const parsed = parseGeneratedDraft(raw, "周末在公园散步");
  assert.ok(parsed);
  assert.equal(parsed!.title, "周末公园散步：把一小时过成小旅行");
  assert.ok(parsed!.markdown.startsWith("# 周末公园散步：把一小时过成小旅行"));
  assert.ok(parsed!.markdown.includes("- 先绕湖走一圈"));
  assert.ok(!parsed!.markdown.includes("好的，以下是"));
  assert.ok(!parsed!.markdown.includes("思考过程"));
  assert.ok(!parsed!.markdown.includes("```"));
  assert.ok(!parsed!.markdown.includes("如需调整"));

  const labelled = parseGeneratedDraft("标题：雨天骑行指南\n\n雨天的路面更安静，适合慢骑。", "雨天骑行");
  assert.equal(labelled?.title, "雨天骑行指南");
  assert.equal(labelled?.markdown, "雨天的路面更安静，适合慢骑。");

  assert.equal(parseGeneratedDraft("好的，我可以帮你写。", "主题"), null);
  assert.equal(parseGeneratedDraft("# 只有标题", "主题"), null);
});

test("studio:edit create persists real generated content as a new draft with a revision", async () => {
  let reply = "";
  const harness = await makeStudioHarness({ llmClient: { complete: async () => reply } });
  const originalDraft = await harness.runtime.getDraft(harness.draftId);
  reply = [
    "好的，以下是一篇小红书图文：",
    "# 周末在公园散步",
    "",
    "周末不想走远，就去公园走一走。",
    "",
    "带一瓶水，放慢脚步，听一听树上的风。",
  ].join("\n");

  const created = expectOk<StudioEditResponse>(
    await harness.handlers["studio:edit"]({
      action: "create",
      message: "帮我写一篇小红书图文，主题是周末在公园散步",
    }),
  );
  assert.equal(created.created, true);
  assert.notEqual(created.draftId, harness.draftId);
  assert.equal(created.title, "周末在公园散步");
  assert.ok(created.content.includes("周末不想走远"));
  assert.ok(!created.content.includes("好的，以下是"));

  const drafts = await harness.runtime.listDrafts();
  assert.equal(drafts.length, 2);
  const saved = await harness.runtime.getDraft(created.draftId);
  assert.equal(saved.markdown, created.content);
  assert.deepEqual(await harness.runtime.getDraft(harness.draftId), originalDraft);

  const listed = await harness.handlers["studio:history-list"]({ draftId: created.draftId });
  assert.equal(listed.ok, true);
  if (!listed.ok) return;
  const versions = (listed.data as { versions: Array<{ source: string }> }).versions;
  assert.equal(versions.length, 1);
  assert.equal(versions[0]!.source, "manual-save");
  const stored = await new VersionHistoryStore({ storage: harness.storage }).list(created.draftId);
  assert.equal(stored[0]!.markdown, created.content);
  assert.equal(harness.pushes.length, 0);
});

test("follow-up edit keeps the same draft and preserves the pre-edit revision", async () => {
  let reply = "";
  const harness = await makeStudioHarness({
    llmClient: { complete: async () => reply },
  });
  reply = "# 周末在公园散步\n\n周末不想走远，就去公园走一走，带上水和一本书。";
  const created = expectOk<StudioEditResponse>(
    await harness.handlers["studio:edit"]({
      action: "create",
      message: "帮我写一篇小红书图文，主题是周末在公园散步",
    }),
  );
  const original = await harness.runtime.getDraft(created.draftId);

  reply = "# 周末在公园散步\n\n周末去公园走走。";
  const proposal = expectOk<StudioEditResponse>(
    await harness.handlers["studio:edit"]({
      draftId: created.draftId,
      action: "rewrite",
      message: "把首段改得短一点",
    }),
  );
  assert.equal(proposal.draftId, created.draftId);
  assert.equal(proposal.diff?.base, original.markdown);
  assert.ok(proposal.diff && proposal.diff.hunks.length >= 1);
  assert.equal((await harness.runtime.getDraft(created.draftId)).markdown, original.markdown);

  const hunks = proposal.diff!.hunks;
  const applied = expectOk<StudioEditResponse>(
    await harness.handlers["studio:apply-diff"]({
      draftId: created.draftId,
      baseContent: proposal.diff!.base,
      proposedContent: proposal.diff!.proposed,
      acceptedHunkIds: hunks.map((hunk) => hunk.id),
    }),
  );
  assert.equal(applied.draftId, created.draftId);
  assert.ok(applied.content.includes("周末去公园走走"));
  assert.ok(!applied.content.includes("带上水和一本书"));

  const after = await harness.runtime.getDraft(created.draftId);
  assert.equal(after.markdown, applied.content);
  const listed = await harness.handlers["studio:history-list"]({ draftId: created.draftId });
  assert.equal(listed.ok, true);
  if (!listed.ok) return;
  const versions = (listed.data as { versions: Array<{ source: string }> }).versions;
  assert.ok(versions.length <= 2);
  const stored = await new VersionHistoryStore({ storage: harness.storage }).list(created.draftId);
  assert.ok(stored.some((version) => version.markdown === original.markdown));
  assert.equal((await harness.runtime.getDraft(created.draftId)).markdown, applied.content);
  assert.equal((await harness.runtime.listDrafts()).length, 2);
  assert.equal(harness.pushes.length, 0);
});

test("second creation request adds a new draft without changing the first", async () => {
  let reply = "";
  const harness = await makeStudioHarness({ llmClient: { complete: async () => reply } });
  reply = "# 周末在公园散步\n\n公园里的风很轻。";
  const first = expectOk<StudioEditResponse>(
    await harness.handlers["studio:edit"]({
      action: "create",
      message: "帮我写一篇小红书图文，主题是周末在公园散步",
    }),
  );
  const firstBefore = await harness.runtime.getDraft(first.draftId);
  reply = "# 雨天骑行\n\n雨天骑车要放慢速度。";
  const second = expectOk<StudioEditResponse>(
    await harness.handlers["studio:edit"]({
      action: "create",
      message: "另写一篇关于雨天骑行的小红书",
    }),
  );
  assert.notEqual(second.draftId, first.draftId);
  assert.deepEqual(await harness.runtime.getDraft(first.draftId), firstBefore);
  assert.equal((await harness.runtime.listDrafts()).length, 3);
  assert.equal(harness.pushes.length, 0);
});

test("studio:edit create validates payloads, missing keys and unusable completions", async () => {
  const harness = await makeStudioHarness({ llmClient: { complete: async () => "好的，我可以帮你写一篇。" } });
  assert.equal(
    expectError(await harness.handlers["studio:edit"]({ action: "create" })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(
      await harness.handlers["studio:edit"]({ action: "create", message: "写一篇小红书图文" }),
    ).code,
    "EDIT_FAILED",
  );
  assert.equal(harness.pushes.length, 0);

  const noKey = await makeStudioHarness({ withApiKey: false });
  assert.equal(
    expectError(
      await noKey.handlers["studio:edit"]({
        action: "create",
        message: "帮我写一篇小红书图文，主题是周末在公园散步",
      }),
    ).code,
    "MISSING_API_KEY",
  );
});

// Guard against an accidental regression in the existing paragraph diff shape.
test("follow-up diff hunks remain paragraph replacements", () => {
  const hunks = diffParagraphs("第一段很长。\n\n第二段。", "第一段短。\n\n第二段。");
  assert.equal(hunks.length, 1);
  assert.equal(hunks[0]!.kind, "replace");
});

test("stopping a pending creation discards the late model reply", async () => {
  const { stopStudioGeneration } = await import("../apps/desktop/src/main/studio-generation.ts");
  let notify!: () => void;
  let resolveAnswer!: (text: string) => void;
  const started = new Promise<void>((resolve) => { notify = resolve; });
  const answer = new Promise<string>((resolve) => { resolveAnswer = resolve; });
  const harness = await makeStudioHarness({
    llmClient: { complete: async () => { notify(); return answer; } },
  });
  const before = await harness.runtime.listDrafts();
  const pending = harness.handlers["studio:edit"]({ action: "create", message: "写一篇周末散步的笔记" });
  await started;
  assert.equal(stopStudioGeneration(harness.runtime), true);
  const result = await pending;
  assert.equal(result.ok, false);
  resolveAnswer("# 不应保存\n\n这是一篇已经取消的稿件。");
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(await harness.runtime.listDrafts(), before);
});
