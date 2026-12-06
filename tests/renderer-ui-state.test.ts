import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { IPC_CHANNELS } from "../apps/desktop/src/shared/ipc-contract.ts";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const RENDERER_DIR = path.join(REPO_ROOT, "apps/desktop/src/renderer");

function readRenderer(file: string): string {
  return fs.readFileSync(path.join(RENDERER_DIR, file), "utf8");
}
import { flush, loadUiState, makeFakeDocument, makeFakeElement, makeTimers } from "./helpers/renderer-ui-harness.ts";

test("ui-state defaults and tab switching are pure", async () => {
  const ui = await loadUiState();
  assert.deepEqual(ui.TABS, ["today", "workshop", "schedule", "accounts"]);
  const state = ui.createUiState();
  assert.equal(state.activeTab, "today");
  assert.equal(state.subagentsCollapsed, true);
  assert.equal(state.styleOpen, false);
  assert.equal(state.selectedDraftId, null);
  assert.equal(state.editorContent, "");
  assert.equal(state.editorTitle, "");
  assert.equal(state.editorDirty, false);
  assert.deepEqual(state.messages, []);
  assert.equal(state.snapshot, null);

  const next = ui.setActiveTab(state, "workshop");
  assert.equal(next.activeTab, "workshop");
  assert.equal(state.activeTab, "today");
  assert.equal(ui.setActiveTab(state, "nope"), state);

  const toggled = ui.toggleSubagents(state);
  assert.equal(toggled.subagentsCollapsed, false);
  assert.equal(ui.toggleSubagents(toggled).subagentsCollapsed, true);

  const merged = ui.mergeSnapshot(state, { ok: true });
  assert.deepEqual(merged.snapshot, { ok: true });
});

test("renderTabBar marks exactly one tab selected and keeps label order", async () => {
  const ui = await loadUiState();
  const document = makeFakeDocument();
  const bar = ui.renderTabBar(document, { ...ui.createUiState(), activeTab: "workshop" });
  assert.equal(bar.children.length, 4);
  assert.deepEqual(
    bar.children.map((child) => child.textContent),
    ["今日", "工坊", "排期", "账号"],
  );
  const selected = bar.children.filter((child) => child.getAttribute("aria-selected") === "true");
  assert.equal(selected.length, 1);
  assert.equal(selected[0]!.textContent, "工坊");
  for (const child of bar.children) {
    assert.equal(child.getAttribute("role"), "tab");
  }
});

test("subagent labels and rendered lists use Chinese states and stable classes", async () => {
  const ui = await loadUiState();
  const records = [
    { id: "sub_1", type: "chat-reply", state: "running", progress: ["正在生成"], createdAt: "" },
    { id: "sub_2", type: "chat-reply", state: "failed", progress: [], createdAt: "" },
    { id: "sub_3", type: "echo", state: "succeeded", progress: [], createdAt: "", result: { reply: "x" } },
    { id: "sub_4", type: "echo", state: "queued", progress: [], createdAt: "" },
  ];

  assert.deepEqual(ui.subagentLabel(records[0]!), {
    typeText: "对话",
    stateText: "运行中",
    tone: "running",
  });
  assert.deepEqual(ui.subagentLabel(records[1]!), {
    typeText: "对话",
    stateText: "失败",
    tone: "error",
  });
  assert.deepEqual(ui.subagentLabel(records[2]!), {
    typeText: "回声",
    stateText: "已完成",
    tone: "ok",
  });
  assert.equal(ui.subagentLabel({ type: "x", state: "cancelled" }).stateText, "已取消");
  assert.deepEqual(ui.subagentLabel({ type: "guardrail", state: "succeeded" }), {
    typeText: "合规预检",
    stateText: "已完成",
    tone: "ok",
  });

  const list = ui.renderSubagentList(makeFakeDocument(), records);
  assert.equal(list.children.length, 4);
  assert.ok(list.children[0]!.className.includes("state-running"));
  assert.equal(list.children[0]!.children[1]!.textContent, "运行中");
  assert.equal(list.children[0]!.children[2]!.textContent, "正在生成");
  assert.ok(list.children[1]!.className.includes("state-failed"));
  assert.equal(list.children[1]!.children[1]!.textContent, "失败");
  assert.ok(list.children[2]!.className.includes("state-succeeded"));
  const cancelButtons = list.children.filter((item) =>
    item.children.some((child) => child.tagName === "button"),
  );
  assert.equal(cancelButtons.length, 2);
});

test("chat helpers cap history at 200 and only surface succeeded replies", async () => {
  const ui = await loadUiState();
  let state = ui.createUiState();
  for (let index = 0; index < 205; index += 1) {
    state = ui.appendChatMessage(state, { role: "user", text: `m${index}` });
  }
  assert.equal(state.messages.length, 200);
  assert.equal(state.messages[0]!.text, "m5");
  assert.equal(state.messages[199]!.text, "m204");

  assert.equal(ui.chatReplyFrom({ state: "succeeded", result: { reply: "你好" } }), "你好");
  assert.equal(ui.chatReplyFrom({ state: "failed", result: { reply: "x" } }), null);
  assert.equal(ui.chatReplyFrom({ state: "succeeded", result: { other: 1 } }), null);
  assert.equal(ui.chatReplyFrom({ state: "running" }), null);
});

test("reply identity separates a new session from a reused coordinator id", async () => {
  const ui = await loadUiState();
  const previous = {
    id: "sub_1",
    type: "chat-reply",
    state: "succeeded",
    createdAt: "2026-12-06T01:00:00.000Z",
  };
  const current = { ...previous, createdAt: "2026-12-06T02:00:00.000Z" };
  assert.notEqual(ui.replyIdentity(previous), ui.replyIdentity(current));
  assert.equal(ui.replyIdentity(previous), ui.replyIdentity({ ...previous }));
  assert.equal(ui.replyIdentity({}), "|");
});

test("createPoller keeps polling after one failure and stops cleanly", async () => {
  const ui = await loadUiState();
  const timers = makeTimers();
  let calls = 0;
  const seen: unknown[] = [];
  const poller = ui.createPoller(
    async () => {
      calls += 1;
      if (calls === 2) throw new Error("transient failure");
      return { calls };
    },
    (snapshot) => seen.push(snapshot),
    timers,
    1000,
  );

  poller.start();
  assert.equal(timers.isActive(), true);
  assert.equal(calls, 0);

  timers.tick();
  await flush();
  assert.equal(calls, 1);
  assert.equal(seen.length, 1);

  timers.tick();
  await flush();
  assert.equal(calls, 2);
  assert.equal(seen.length, 1);

  timers.tick();
  await flush();
  assert.equal(calls, 3);
  assert.equal(seen.length, 2);

  poller.stop();
  assert.equal(timers.isActive(), false);
  timers.tick();
  await flush();
  assert.equal(calls, 3);
});

test("createPoller skips overlapping ticks and surfaces failures", async () => {
  const ui = await loadUiState();
  const timers = makeTimers();
  let calls = 0;
  let release: (value: unknown) => void = () => undefined;
  const pending = new Promise<unknown>((resolve) => {
    release = resolve;
  });
  const seen: unknown[] = [];
  const errors: unknown[] = [];
  const poller = ui.createPoller(
    () => {
      calls += 1;
      return calls === 1 ? pending : Promise.reject(new Error("transient failure"));
    },
    (snapshot) => seen.push(snapshot),
    timers,
    1000,
    (error) => errors.push(error),
  );

  poller.start();
  timers.tick();
  await flush();
  assert.equal(calls, 1);

  timers.tick();
  await flush();
  assert.equal(calls, 1, "overlapping tick must be skipped while one is in flight");

  release({ ok: true });
  await flush();
  assert.equal(seen.length, 1);

  timers.tick();
  await flush();
  assert.equal(calls, 2);
  assert.equal(seen.length, 1);
  assert.equal(errors.length, 1);
  assert.equal(errors[0] instanceof Error, true);

  poller.stop();
});

test("renderMcpServerSelect shows the empty hint on first render and caches afterwards", async () => {
  const ui = await loadUiState();
  const document = makeFakeDocument();
  const select = makeFakeElement("select");

  const initial = ui.renderMcpServerSelect(document, select, [], null);
  assert.equal(initial, "");
  assert.equal(select.disabled, true);
  assert.equal(select.children.length, 1);
  const hint = select.children[0]!;
  assert.equal(hint.textContent, "在 mcp-servers.json 注册 Notion / Google Docs");
  assert.equal(hint.value, "");
  assert.equal(hint.disabled, true);
  assert.equal(hint.selected, true);

  assert.equal(ui.renderMcpServerSelect(document, select, [], ""), null);
  assert.equal(select.children.length, 1);

  const servers = [
    { id: "notion", name: "Notion" },
    { id: "google-docs", name: "Google Docs" },
  ];
  assert.equal(ui.renderMcpServerSelect(document, select, servers, ""), "notion|google-docs");
  assert.equal(select.disabled, false);
  assert.deepEqual(
    select.children.map((option) => option.value),
    ["notion", "google-docs"],
  );
  assert.deepEqual(
    select.children.map((option) => option.textContent),
    ["Notion", "Google Docs"],
  );
  assert.equal(ui.renderMcpServerSelect(document, select, servers, "notion|google-docs"), null);

  assert.equal(ui.renderMcpServerSelect(document, select, [], "notion|google-docs"), "");
  assert.equal(select.disabled, true);
});

test("ui-state draft selection, dirty tracking, and edit results are pure", async () => {
  const ui = await loadUiState();
  const state = ui.createUiState();
  const selected = ui.selectDraft(state, {
    id: "draft_1",
    title: "原标题",
    markdown: "# 原正文",
  });
  assert.equal(selected.selectedDraftId, "draft_1");
  assert.equal(selected.editorTitle, "原标题");
  assert.equal(selected.editorContent, "# 原正文");
  assert.equal(selected.editorDirty, false);
  assert.equal(state.selectedDraftId, null);

  const dirty = ui.setEditorContent(selected, "# 新正文", "新标题");
  assert.equal(dirty.editorContent, "# 新正文");
  assert.equal(dirty.editorTitle, "新标题");
  assert.equal(dirty.editorDirty, true);
  assert.equal(selected.editorDirty, false);

  const saved = ui.markEditorSaved(dirty, { content: "# 新正文", title: "新标题" });
  assert.equal(saved.editorDirty, false);
  assert.equal(saved.editorContent, "# 新正文");

  const applied = ui.applyStudioEditResult(selected, {
    content: "# AI 正文",
    title: "AI 标题",
    canUndo: true,
    canRedo: false,
  });
  assert.equal(applied.editorContent, "# AI 正文");
  assert.equal(applied.editorTitle, "AI 标题");
  assert.equal(applied.editorDirty, false);

  const cleared = ui.clearDraftSelection(dirty);
  assert.equal(cleared.selectedDraftId, null);
  assert.equal(cleared.editorContent, "");
  assert.equal(cleared.editorTitle, "");
  assert.equal(cleared.editorDirty, false);
});

test("ui-state renders drafts, card pages, and guardrail findings safely", async () => {
  const ui = await loadUiState();
  const document = makeFakeDocument();

  const list = ui.renderDraftList(
    document,
    [
      { id: "draft_1", title: "甲", source: "notion", status: "draft" },
      { id: "draft_2", title: "乙", source: "notion", status: "pushed" },
    ],
    "draft_2",
  );
  assert.equal(list.children.length, 2);
  assert.ok(!list.children[0]!.className.includes("selected"));
  assert.ok(list.children[1]!.className.includes("selected"));
  const firstButton = list.children[0]!.children.find((child) => child.tagName === "button")!;
  assert.equal(firstButton.dataset.draftId, "draft_1");
  assert.equal(firstButton.textContent, "甲");
  assert.equal(
    ui.renderDraftList(document, [], null).children[0]!.textContent,
    "暂无导入草稿。",
  );

  const pages = ui.renderCardPages(document, [
    {
      index: 0,
      width: 1080,
      height: 1440,
      pngDataUrl: "data:image/png;base64,AA",
    },
    { index: 1, width: 1080, height: 1440 },
  ]);
  assert.equal(pages.children.length, 2);
  const image = pages.children[0]!.children[0]!;
  assert.equal(image.tagName, "img");
  assert.equal(image.className, "card-page");
  assert.equal(image.src, "data:image/png;base64,AA");
  assert.ok(pages.children[1]!.textContent.includes("PNG 需桌面运行"));

  const report = ui.renderGuardrailReport(document, {
    platform: "douyin",
    ok: false,
    findings: [
      { code: "SENSITIVE_WORD", severity: "block", message: "阻断项" },
      { code: "EXTERNAL_LINK", severity: "warn", message: "提醒项" },
    ],
    counts: { block: 1, warn: 1 },
  });
  assert.equal(report.children.length, 2);
  assert.ok(report.children[0]!.className.includes("block"));
  assert.equal(report.children[0]!.textContent, "阻断项");
  assert.ok(report.children[1]!.className.includes("warn"));
  assert.equal(report.children[1]!.textContent, "提醒项");
  assert.equal(ui.guardrailTone({ severity: "block" }), "block");
  assert.equal(ui.guardrailTone({ severity: "warn" }), "warn");
  assert.equal(
    ui.renderGuardrailReport(document, { findings: [] }).children[0]!.textContent,
    "未发现合规问题。",
  );
});

