import assert from "node:assert/strict";
import test from "node:test";
import { buildHarnessSystemPrompt } from "../packages/core/src/agent/harness-prompt.ts";
import { normalizeAssistantReply } from "../packages/core/src/agent/output-normalizer.ts";
import {
  CREATOR_PLAYBOOKS,
  findPlaybookById,
  getPlaybooksForTab,
  type CreatorPlaybook,
} from "../packages/core/src/agent/playbooks.ts";
import {
  extractSuggestedTitle,
  parseChatMarkdown,
  parseInlineMarkdown,
} from "../apps/desktop/src/renderer-react/domain/chat-markdown.ts";
import {
  clampFloatRect,
  clampInspectorWidth,
  clampPetHeight,
  clampSidebarWidth,
  LAYOUT_STORAGE_KEY,
  useLayoutStore,
} from "../apps/desktop/src/renderer-react/stores/layout-store.ts";

test("buildHarnessSystemPrompt injects DeepSeek-style formatting rules, CLI guide, STYLE.md & draft context", () => {
  const prompt = buildHarnessSystemPrompt({
    now: new Date("2026-06-15T09:30:00.000Z"),
    activeTab: "workshop",
    selectedDraft: {
      id: "draft_42",
      title: "如何打造高质量创作者工作流",
      wordCount: 1280,
      excerpt: "第一段：不要把写作工具和发布工具混为一谈。",
    },
    styleMarkdown: "语气克制、多用短句、结论先行。",
    cliAvailable: true,
  });

  assert.ok(prompt.includes("结论先行，拒绝废话"));
  assert.ok(prompt.includes("结构化 Markdown 排版"));
  assert.ok(prompt.includes("mediadesk_cli"));
  assert.ok(prompt.includes("draft_42"));
  assert.ok(prompt.includes("如何打造高质量创作者工作流"));
  assert.ok(prompt.includes("语气克制、多用短句、结论先行。"));
  assert.ok(prompt.includes("交付前自检"));
});

test("buildHarnessSystemPrompt renders a compact live workspace snapshot when provided", () => {
  const prompt = buildHarnessSystemPrompt({
    workspaceSummary: {
      goals: { todayWords: 320, dailyTarget: 1500, streak: 4 },
      recentDrafts: [
        { id: "draft_a", title: "种子草稿标题", words: 820, status: "draft" },
      ],
      recentIdeas: [
        { id: "idea-0001", title: "种子灵感标题", tags: ["增长", "选题"] },
      ],
      upcomingSchedule: [
        {
          id: "sch-1",
          draftId: "draft_a",
          platform: "wechat-mp",
          plannedAt: "2026-06-16T09:00:00.000Z",
          status: "scheduled",
        },
      ],
      activeLlm: { name: "DeepSeek", model: "deepseek-chat" },
    },
  });

  assert.ok(prompt.includes("## 实时工作区快照（可直接引用，无需重复查询）"));
  assert.ok(prompt.includes("320/1500 字"));
  assert.ok(prompt.includes("连续达标 4 天"));
  assert.ok(prompt.includes("draft_a"));
  assert.ok(prompt.includes("种子草稿标题"));
  assert.ok(prompt.includes("种子灵感标题"));
  assert.ok(prompt.includes("wechat-mp"));
  assert.ok(prompt.includes("DeepSeek · deepseek-chat"));
  assert.ok(!buildHarnessSystemPrompt({}).includes("实时工作区快照"));
});

test("CREATOR_PLAYBOOKS covers all four tabs with clean labels and structured briefs", () => {
  const tabs = ["today", "workshop", "schedule", "accounts"] as const;
  for (const tab of tabs) {
    const playbooks: CreatorPlaybook[] = getPlaybooksForTab(tab);
    assert.ok(playbooks.length >= 2, `${tab} needs at least two playbooks`);
    for (const playbook of playbooks) {
      assert.equal(playbook.tab, tab);
      assert.ok(playbook.label.length > 0 && playbook.label.length <= 12, playbook.label);
      assert.ok(playbook.displayPrompt.length >= 12, playbook.id);
      assert.ok(
        playbook.instruction.includes("Markdown") ||
          playbook.instruction.includes("表格") ||
          playbook.instruction.includes("改写"),
        playbook.id,
      );
      assert.equal(findPlaybookById(playbook.id), playbook);
    }
  }

  const ids = CREATOR_PLAYBOOKS.map((playbook) => playbook.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(
    CREATOR_PLAYBOOKS.some(
      (playbook) => playbook.tab === "workshop" && playbook.rewriteInStudio === true,
    ),
  );
  assert.equal(findPlaybookById("missing-playbook"), undefined);
});

test("normalizeAssistantReply separates <think> reasoning, strips filler, fixes headings & unclosed fences", () => {
  const raw = [
    "<think>先检查草稿结构，再给三个改进建议。</think>",
    "好的，当然可以！我很乐意为您整理以下方案：",
    "",
    "###核心结论",
    "- 第一条：压缩开场白",
    "```ts",
    "const ok = true;",
  ].join("\n");

  const normalized = normalizeAssistantReply(raw);
  assert.equal(normalized.reasoning, "先检查草稿结构，再给三个改进建议。");
  assert.ok(!normalized.reply.includes("<think>"));
  assert.ok(!normalized.reply.startsWith("好的，当然可以"));
  assert.ok(normalized.reply.includes("### 核心结论"));
  assert.ok(normalized.reply.endsWith("```"));

  // Short direct system replies are preserved untouched
  const short = normalizeAssistantReply("已停止生成。");
  assert.equal(short.reply, "已停止生成。");
  assert.equal(short.reasoning, undefined);
});

test("parseChatMarkdown parses headings, lists, tables, blockquotes, code blocks and sanitizes unsafe links", () => {
  const md = [
    "### 标题对比",
    "",
    "| 方案 | 预估点击率 |",
    "| --- | --- |",
    "| **数据型** | 高 |",
    "| 故事型 | 中 |",
    "",
    "> 结论先行能让前 3 秒留存提升 30%。",
    "",
    "- 使用 `mediadesk status` 查看工作台",
    "- 参考 [安全链接](https://example.com) 与 [恶意链接](javascript:alert(1))",
    "",
    "```bash",
    "mediadesk draft list --json",
    "```",
  ].join("\n");

  const blocks = parseChatMarkdown(md);
  assert.equal(blocks[0]?.type, "heading");
  assert.equal(blocks[1]?.type, "table");
  assert.equal(blocks[2]?.type, "blockquote");
  assert.equal(blocks[3]?.type, "list");
  assert.equal(blocks[4]?.type, "code");

  const inline = parseInlineMarkdown("访问 [OK](https://apple.com) 和 [BAD](javascript:void(0))");
  assert.ok(inline.some((t) => t.type === "link" && t.href === "https://apple.com"));
  assert.ok(!inline.some((t) => t.type === "link" && t.href.startsWith("javascript:")));

  assert.equal(extractSuggestedTitle(md), "标题对比");
});

test("extractSuggestedTitle skips meta lines, prefers headings & 《...》 quotes, cuts cleanly", () => {
  // Generic meta heading is skipped; the real heading wins.
  assert.equal(
    extractSuggestedTitle("# 选题对比表\n\n工作区为空，先写一篇草稿吧。\n\n### 真正的标题"),
    "真正的标题",
  );
  // Chinese book-title quote when no real heading exists.
  assert.equal(
    extractSuggestedTitle("推荐标题：《凌晨三点的创作者》\n后续说明"),
    "凌晨三点的创作者",
  );
  // Bold lead-in.
  assert.equal(
    extractSuggestedTitle("**一句能抓住人的开头**\n\n正文"),
    "一句能抓住人的开头",
  );
  // Fallback skips the meta line and cuts at sentence punctuation.
  assert.equal(
    extractSuggestedTitle("工作区为空，请先创建草稿。\n今天想聊聊稳定输出的方法。后面还有内容"),
    "今天想聊聊稳定输出的方法",
  );
  // Empty / structure-only input still yields a usable label.
  assert.equal(extractSuggestedTitle("| a | b |\n| --- | --- |"), "Pi 助手生成草稿");
});

test("advice playbooks route through the agent loop, never a full-draft rewrite", () => {
  for (const id of ["polish-opening", "title-ideas", "compliance-check"]) {
    const playbook = findPlaybookById(id);
    assert.ok(playbook, id);
    assert.notEqual(playbook.rewriteInStudio, true, `${id} must not replace the whole draft`);
  }
  assert.equal(findPlaybookById("more-colloquial")?.rewriteInStudio, true);
});

test("layout store toggles left/right docks and spawns floating toward the right half", () => {
  assert.equal(useLayoutStore.getState().sidebarMode, "dock-left");
  useLayoutStore.getState().toggleSidebarSide();
  assert.equal(useLayoutStore.getState().sidebarMode, "dock-right");
  useLayoutStore.getState().toggleSidebarSide();
  assert.equal(useLayoutStore.getState().sidebarMode, "dock-left");

  // Entering floating mode parks the HUD toward the right so its left edge has room.
  useLayoutStore.getState().toggleSidebarFloat();
  assert.equal(useLayoutStore.getState().sidebarMode, "floating");
  assert.ok(useLayoutStore.getState().floatRect.x >= 80);
  // Exiting floating returns to a dock instead of a legacy "docked" value.
  useLayoutStore.getState().toggleSidebarFloat();
  assert.equal(useLayoutStore.getState().sidebarMode, "dock-left");

  // Left-edge drag (negative dx) widens up to the 680px ceiling.
  assert.equal(clampSidebarWidth(-999), 260);
  assert.equal(clampSidebarWidth(9999), 680);
});

test("layout store clamping enforces safe macOS resize bounds", () => {
  assert.equal(LAYOUT_STORAGE_KEY, "mediadesk.layout.v1");
  assert.equal(clampSidebarWidth(100), 260);
  assert.equal(clampSidebarWidth(999), 680);
  assert.equal(clampPetHeight(20), 104);
  assert.equal(clampPetHeight(999), 248);
  assert.equal(clampInspectorWidth(100), 272);
  assert.equal(clampInspectorWidth(999), 560);

  const clamped = clampFloatRect({ x: -50, y: 10, width: 120, height: 100 });
  assert.equal(clamped.x, 12);
  assert.equal(clamped.y, 56);
  assert.equal(clamped.width, 300);
  assert.equal(clamped.height, 420);
});

test("social hashtags stay literal after the last paragraph", () => {
  const post = "# 周末散步\n\n沿湖走一走。\n\n#公园散步 #周末日常";
  assert.equal(normalizeAssistantReply(post).reply, post);
  assert.equal(normalizeAssistantReply("###标题\n\n正文").reply, "### 标题\n\n正文");
});
