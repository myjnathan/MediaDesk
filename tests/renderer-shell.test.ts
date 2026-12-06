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

// --- Task 7: design tokens & color gate --------------------------------------

test("design tokens expose Apple blue and a six-step graphite scale with no orange", () => {
  const css = readRenderer("design-tokens.css");
  assert.match(css, /--brand-blue\s*:\s*#0095ff/i);
  assert.match(css, /--brand-blue-strong\s*:\s*#007aff/i);
  for (const level of ["900", "700", "500", "300", "100", "50"]) {
    assert.match(css, new RegExp(`--graphite-${level}\\s*:`), `missing --graphite-${level}`);
  }
  assert.match(css, /color-scheme\s*:\s*light/);
  assert.doesNotMatch(css, /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b/i);
});

test("renderer files outside design-tokens.css contain no raw color literals", () => {
  const colorLiteral = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;
  for (const file of ["index.html", "styles.css", "app.mjs", "ui-state.mjs"]) {
    const source = readRenderer(file);
    assert.ok(!colorLiteral.test(source), `${file} contains a raw hex color`);
    assert.ok(!/\brgba?\s*\(/i.test(source), `${file} contains rgb()`);
    assert.ok(!/\bhsla?\s*\(/i.test(source), `${file} contains hsl()`);
  }
  assert.ok(readRenderer("styles.css").includes("var(--brand-blue"));
});

// --- Task 8: two-column HTML shell & static contract -------------------------

test("index.html renders the two-column shell with four ordered tabs and ARIA wiring", () => {
  const html = readRenderer("index.html");
  assert.ok(html.includes('class="app-shell"'));
  assert.ok(html.includes('id="chat-pane"'));
  assert.ok(html.includes('id="workspace"'));

  const tabs = [...html.matchAll(/id="tab-([a-z]+)"[^>]*>([^<]+)</g)];
  assert.deepEqual(tabs.map((match) => match[1]), ["today", "workshop", "schedule", "accounts"]);
  assert.deepEqual(tabs.map((match) => match[2]!.trim()), ["今日", "工坊", "排期", "账号"]);

  for (const id of ["today", "workshop", "schedule", "accounts"]) {
    assert.match(html, new RegExp(`id="tab-${id}"[^>]*role="tab"`));
    assert.ok(html.includes(`aria-controls="panel-${id}"`));
    assert.match(html, new RegExp(`id="panel-${id}"[^>]*role="tabpanel"`));
    assert.ok(html.includes(`aria-labelledby="tab-${id}"`));
  }
  assert.match(html, /id="tab-today"[^>]*aria-selected="true"/);
  assert.equal((html.match(/aria-selected="true"/g) ?? []).length, 1);
  assert.doesNotMatch(html, /id="panel-today"[^>]*\bhidden\b/);
  for (const id of ["workshop", "schedule", "accounts"]) {
    assert.match(html, new RegExp(`id="panel-${id}"[^>]*\\bhidden\\b`));
  }
});

test("index.html contains the left-column, MCP importer, and accounts controls", () => {
  const html = readRenderer("index.html");
  for (const id of [
    "billing-status",
    "style-capsule",
    "style-editor",
    "style-count",
    "btn-style-save",
    "style-status",
    "subagent-strip",
    "btn-subagent-toggle",
    "subagent-count",
    "subagent-list",
    "chat-log",
    "chat-form",
    "chat-input",
    "btn-chat-send",
    "briefing-output",
    "btn-briefing",
    "mcp-server-select",
    "mcp-document-id",
    "mcp-title",
    "btn-mcp-import",
    "mcp-status",
    "mcp-drawer",
    "btn-open-mcp-workshop",
    "btn-open-mcp-accounts",
    "mcp-json-input",
    "btn-mcp-import-json",
    "mcp-preset-list",
    "mcp-preset-form",
    "mcp-server-list",
    "mcp-tool-list",
    "draft-list",
    "schedule-empty",
    "schedule-draft-count",
    "schedule-subagent-count",
    "platform-grid",
    "btn-sync-all",
    "status-line",
    "license-form",
    "llm-form",
    "api-key-list",
    "api-key-create",
  ]) {
    assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.match(html, /id="style-input"[^>]*maxlength="20000"/);
  assert.ok(html.includes('aria-expanded="false"'));
  assert.ok(html.includes('aria-controls="style-editor"'));
});

test("index.html keeps CSP, local assets, and design tokens before styles", () => {
  const html = readRenderer("index.html");
  assert.ok(html.includes("default-src 'self'"));
  assert.ok(html.includes("script-src 'self'"));
  assert.ok(html.includes("connect-src 'none'"));
  const tokensIndex = html.indexOf('href="design-tokens.css"');
  const stylesIndex = html.indexOf('href="styles.css"');
  assert.ok(tokensIndex >= 0, "missing design-tokens.css link");
  assert.ok(stylesIndex > tokensIndex, "design-tokens.css must load before styles.css");
  assert.ok(/<script\b[^>]*type="module"[^>]*src="app\.mjs"/.test(html));
  assert.ok(!/<script\b(?![^>]*\bsrc\s*=)[^>]*>/i.test(html), "no inline <script> blocks allowed");
  assert.ok(!/\bstyle\s*=/i.test(html), "no inline style attributes allowed");
  assert.ok(!/https?:\/\//i.test(html), "no remote URLs allowed");
});

test("index.html adds the workshop editor, render, guardrail, and draft-box controls", () => {
  const html = readRenderer("index.html");
  for (const id of [
    "chat-context",
    "editor-context",
    "draft-title",
    "draft-editor",
    "btn-editor-save",
    "btn-editor-undo",
    "btn-editor-redo",
    "btn-editor-close",
    "editor-status",
    "card-theme",
    "card-scale",
    "card-preview",
    "btn-render-card",
    "card-status",
    "btn-export-png",
    "btn-export-zip",
    "btn-open-export",
    "export-status",
    "wechat-output",
    "btn-render-wechat",
    "btn-copy-wechat",
    "btn-copy-wechat-rich",
    "wechat-status",
    "guardrail-platform",
    "btn-guardrail",
    "guardrail-summary",
    "guardrail-report",
    "push-platform",
    "btn-push-drafts",
    "push-status",
  ]) {
    assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.match(html, /img-src 'self' data:/);
  assert.ok(html.includes("推入草稿箱"));
  assert.ok(!html.includes('id="btn-publish"'), "no publish button allowed");
  assert.ok(!html.includes("studio:publish"), "no publish channel allowed");
  assert.ok(!/\bstyle\s*=/i.test(html), "no inline style attributes allowed");
});

test("design tokens define three studio themes and every studio token", () => {
  const css = readRenderer("design-tokens.css");
  for (const theme of ["apple", "paper", "ink"]) {
    assert.match(css, new RegExp(`\\.studio-theme-${theme}\\s*\\{`), `missing ${theme} theme`);
  }
  for (const token of [
    "--studio-bg",
    "--studio-fg",
    "--studio-muted",
    "--studio-accent",
    "--studio-rule",
    "--studio-quote-bg",
    "--studio-code-bg",
    "--studio-title",
  ]) {
    assert.match(css, new RegExp(`${token}\\s*:`), `missing ${token}`);
  }
  assert.doesNotMatch(css, /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b/i);
});

test("packages/core/src/studio contains no raw color literals", () => {
  const studioDir = path.join(REPO_ROOT, "packages/core/src/studio");
  const colorLiteral = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;
  for (const file of fs.readdirSync(studioDir).filter((name) => name.endsWith(".ts"))) {
    const source = fs.readFileSync(path.join(studioDir, file), "utf8");
    assert.ok(!colorLiteral.test(source), `${file} contains a raw hex color`);
    assert.ok(!/\b(?:rgba?|hsla?)\s*\(/i.test(source), `${file} contains a functional color`);
  }
});

// --- Task 10: app wiring static checks ---------------------------------------

test("app.mjs binds only allowlisted channels and safe DOM APIs", () => {
  const source = readRenderer("app.mjs");
  const literals = [
    ...source.matchAll(
      /["']((?:platforms|vault|llm|briefing|billing|apikeys|workspace|subagents|mcp|style|studio|schedule|drafts|x):[a-z-]+)["']/g,
    ),
  ].map((match) => match[1]!);
  assert.ok(literals.length > 0);
  const known = new Set<string>(IPC_CHANNELS);
  for (const literal of literals) {
    assert.ok(known.has(literal), `unknown channel literal ${literal}`);
  }
  for (const required of [
    "workspace:snapshot",
    "subagents:start",
    "subagents:cancel",
    "mcp:import-draft",
    "mcp:list-servers",
    "mcp:import-json",
    "mcp:save-server",
    "mcp:remove-server",
    "mcp:test-connection",
    "mcp:list-tools",
    "style:save",
    "platforms:list",
    "platforms:sync",
    "platforms:session-start",
    "briefing:generate",
    "billing:status",
    "llm:get-config",
    "llm:test-connection",
    "drafts:create",
    "x:open-composer",
    "apikeys:list",
    "apikeys:issue",
    "studio:edit",
    "studio:render-card",
    "studio:wechat-theme",
    "studio:guardrail",
    "studio:push-drafts",
    "studio:copy-wechat",
    "studio:export-cards",
    "studio:reveal-export",
    "studio:push-drafts-batch",
    "x:copy-compliant-tweet",
    "schedule:list",
    "schedule:create",
    "schedule:reschedule",
    "schedule:complete",
  ]) {
    assert.ok(literals.includes(required), `missing interaction ${required}`);
  }
  assert.ok(!source.includes("studio:publish"), "no publish channel allowed");
  for (const banned of [
    "innerHTML",
    "outerHTML",
    "insertAdjacentHTML",
    "eval(",
    "new Function",
    "document.write",
  ]) {
    assert.ok(!source.includes(banned), `banned DOM API ${banned}`);
  }
  assert.ok(!/\bstyle\s*\.\s*\w+\s*=/.test(source), "no inline style writes allowed");
  assert.ok(source.includes("beforeunload"), "polling timers must be cleared on unload");
  assert.ok(source.includes("replyIdentity"), "chat dedupe must be scoped by session identity");
  assert.ok(source.includes("btn-qr"));
  assert.ok(!/from\s+["']node:/.test(source), "renderer must not import Node modules");
  assert.ok(!/\brequire\s*\(/.test(source), "renderer must not use require()");
});

test("renderer sources contain no OS absolute paths", () => {
  for (const file of ["index.html", "styles.css", "app.mjs", "ui-state.mjs"]) {
    const source = readRenderer(file);
    assert.ok(!/[A-Za-z]:\\\\/.test(source), `${file} contains a Windows absolute path`);
    assert.ok(!/\/Users\//.test(source), `${file} contains a macOS absolute path`);
    assert.ok(!/~\//.test(source), `${file} contains a home shorthand`);
  }
});

// --- Task 9: ui-state pure helpers with a fake document ---------------------

interface FakeElement {
  tagName: string;
  className: string;
  textContent: string;
  hidden: boolean;
  type: string;
  disabled: boolean;
  selected: boolean;
  value: string;
  src: string;
  alt: string;
  dataset: Record<string, string>;
  children: FakeElement[];
  attrs: Map<string, string>;
  listeners: Map<string, Array<() => void>>;
  append(...nodes: FakeElement[]): void;
  replaceChildren(...nodes: FakeElement[]): void;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  addEventListener(event: string, listener: () => void): void;
  click(): void;
}

function makeFakeElement(tagName: string): FakeElement {
  return {
    tagName,
    className: "",
    textContent: "",
    hidden: false,
    type: "",
    disabled: false,
    selected: false,
    value: "",
    src: "",
    alt: "",
    dataset: {},
    children: [],
    attrs: new Map<string, string>(),
    listeners: new Map<string, Array<() => void>>(),
    append(...nodes: FakeElement[]): void {
      this.children.push(...nodes);
    },
    replaceChildren(...nodes: FakeElement[]): void {
      this.children = [...nodes];
    },
    setAttribute(name: string, value: string): void {
      this.attrs.set(name, value);
    },
    getAttribute(name: string): string | null {
      return this.attrs.get(name) ?? null;
    },
    addEventListener(event: string, listener: () => void): void {
      const existing = this.listeners.get(event) ?? [];
      existing.push(listener);
      this.listeners.set(event, existing);
    },
    click(): void {
      for (const listener of this.listeners.get("click") ?? []) listener();
    },
  };
}

interface FakeDocument {
  createElement(tagName: string): FakeElement;
}

interface UiState {
  activeTab: string;
  subagentsCollapsed: boolean;
  styleOpen: boolean;
  selectedDraftId: string | null;
  editorContent: string;
  editorTitle: string;
  editorDirty: boolean;
  messages: Array<Record<string, unknown>>;
  snapshot: unknown;
}

interface UiModule {
  TABS: string[];
  createUiState(): UiState;
  setActiveTab(state: UiState, tab: string): UiState;
  toggleSubagents(state: UiState): UiState;
  appendChatMessage(state: UiState, message: Record<string, unknown>): UiState;
  mergeSnapshot(state: UiState, snapshot: unknown): UiState;
  llmPreset(name: string): { baseUrl: string; model: string; apiKey?: string } | null;
  subagentLabel(record: Record<string, unknown>): { typeText: string; stateText: string; tone: string };
  chatReplyFrom(record: Record<string, unknown>): string | null;
  replyIdentity(record: Record<string, unknown>): string;
  createPoller(
    fetchSnapshot: () => Promise<unknown>,
    onSnapshot: (snapshot: unknown) => void,
    timers: {
      setInterval(callback: () => void, intervalMs: number): number;
      clearInterval(handle: number): void;
    },
    intervalMs: number,
    onError?: (error: unknown) => void,
  ): { start(): void; stop(): void };
  renderMcpServerSelect(
    document: FakeDocument,
    select: FakeElement,
    servers: Array<{ id: string; name?: string }>,
    previousKey?: string | null,
  ): string | null;
  renderTabBar(document: FakeDocument, state: UiState): FakeElement;
  renderSubagentList(document: FakeDocument, records: Array<Record<string, unknown>>): FakeElement;
  selectDraft(state: UiState, draft: Record<string, unknown>): UiState;
  setEditorContent(state: UiState, content: string, title?: string): UiState;
  markEditorSaved(state: UiState, result: Record<string, unknown>): UiState;
  applyStudioEditResult(state: UiState, result: Record<string, unknown>): UiState;
  clearDraftSelection(state: UiState): UiState;
  guardrailTone(finding: Record<string, unknown>): string;
  renderDraftList(
    document: FakeDocument,
    drafts: Array<Record<string, unknown>>,
    selectedId: string | null,
  ): FakeElement;
  renderCardPages(document: FakeDocument, pages: Array<Record<string, unknown>>): FakeElement;
  renderGuardrailReport(document: FakeDocument, report: Record<string, unknown>): FakeElement;
  SESSION_STATE_TEXT: Record<string, string>;
  sessionStateText(view: Record<string, unknown> | null | undefined): string;
  sessionNeedsHuman(view: Record<string, unknown> | null | undefined): boolean;
  renderSessionGrid(
    document: FakeDocument,
    views: Array<Record<string, unknown>>,
    onStart?: (platform: string) => void,
  ): FakeElement;
  groupScheduleItems(items: Array<Record<string, unknown>>): {
    days: Array<{ dateKey: string; items: Array<Record<string, unknown>> }>;
    unscheduled: Array<Record<string, unknown>>;
  };
  buildScheduleWeek(
    anchorIso: string,
    items: Array<Record<string, unknown>>,
  ): {
    weekStart: string;
    label: string;
    days: Array<{
      dateKey: string;
      weekday: string;
      dateLabel: string;
      items: Array<Record<string, unknown>>;
    }>;
  };
  scheduleStatusLabel(status: string): string;
  scheduleStatusTone(status: string): string;
  scheduleCatchUpSummary(
    items: Array<Record<string, unknown>>,
    nowIso: string,
    windowMs?: number,
  ): { count: number; message: string | null };
  syncScheduleEmptyState(empty: FakeElement, items: Array<Record<string, unknown>>): FakeElement | null;
  renderScheduleWeek(document: FakeDocument, container: FakeElement, view: unknown): FakeElement;
  renderScheduleList(
    document: FakeDocument,
    container: FakeElement,
    items: Array<Record<string, unknown>>,
  ): FakeElement;
  renderDraftBatchResults(
    document: FakeDocument,
    container: FakeElement,
    results: Array<Record<string, unknown>>,
  ): FakeElement;
}

async function loadUiState(): Promise<UiModule> {
  const url = pathToFileURL(path.join(RENDERER_DIR, "ui-state.mjs")).href;
  return (await import(url)) as UiModule;
}

function makeFakeDocument(): FakeDocument {
  return { createElement: (tagName: string) => makeFakeElement(tagName) };
}

function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function makeTimers() {
  let callback: (() => void) | null = null;
  let nextId = 1;
  let current = 0;
  return {
    setInterval(fn: () => void): number {
      callback = fn;
      current = nextId;
      nextId += 1;
      return current;
    },
    clearInterval(handle: number): void {
      if (handle === current) callback = null;
    },
    tick(): void {
      callback?.();
    },
    isActive(): boolean {
      return callback !== null;
    },
  };
}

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

// --- Task 11: single-file renderer build -------------------------------------

test("build-desktop bundles app.mjs as browser ESM and copies only static assets", () => {
  const source = fs.readFileSync(path.join(REPO_ROOT, "scripts/build-desktop.mjs"), "utf8");
  assert.ok(source.includes("apps/desktop/src/renderer/app.mjs"));
  assert.match(source, /platform:\s*"browser"/);
  assert.match(source, /format:\s*"esm"/);
  assert.match(source, /target:\s*"chrome120"/);
  assert.ok(source.includes("renderer/app.mjs"));
  for (const asset of ["index.html", "styles.css", "design-tokens.css"]) {
    assert.ok(source.includes(asset), `build must copy ${asset}`);
  }
});

// --- Slice 4: account session status UI -------------------------------------

test("accounts panel exposes session status, login controls, and the human-action alert", () => {
  const html = readRenderer("index.html");
  assert.ok(html.includes('id="session-grid"'));
  assert.match(html, /id="session-alert"[^>]*role="alert"/);
  assert.match(html, /id="session-alert"[^>]*\bhidden\b/);
  assert.ok(html.includes("人工验证"));

  const css = readRenderer("styles.css");
  for (const selector of [".session-alert", ".session-grid", ".session-card", ".session-state"]) {
    assert.ok(css.includes(selector), `missing ${selector}`);
  }
  assert.ok(css.includes(".session-alert[hidden]"));
});

test("ui-state renders session state labels and flags human action", async () => {
  const ui = await loadUiState();
  assert.deepEqual(ui.SESSION_STATE_TEXT, {
    idle: "未登录",
    opening: "打开中",
    awaiting_user: "等待扫码",
    human_action_required: "需要人工验证",
    authenticated: "已登录",
    expired: "已过期",
    closed: "已关闭",
    error: "出错",
  });
  assert.equal(ui.sessionStateText({ state: "human_action_required" }), "需要人工验证");
  assert.equal(ui.sessionStateText(null), "未登录");
  assert.equal(ui.sessionNeedsHuman({ state: "human_action_required" }), true);
  assert.equal(ui.sessionNeedsHuman({ state: "authenticated" }), false);

  const starts: string[] = [];
  const grid = ui.renderSessionGrid(
    makeFakeDocument(),
    [
      { platform: "douyin", displayName: "抖音", state: "human_action_required" },
      { platform: "x", displayName: "X", state: "authenticated" },
    ],
    (platform) => starts.push(platform),
  );
  assert.equal(grid.children.length, 2);

  const humanCard = grid.children[0]!;
  assert.ok(humanCard.className.includes("state-human_action_required"));
  assert.equal(humanCard.children[0]!.textContent, "抖音");
  assert.equal(humanCard.children[1]!.textContent, "需要人工验证");
  const humanButton = humanCard.children[2]!;
  assert.equal(humanButton.textContent, "打开登录");
  assert.equal(humanButton.dataset.platform, "douyin");
  humanButton.click();
  assert.deepEqual(starts, ["douyin"]);

  const authedCard = grid.children[1]!;
  assert.equal(authedCard.children[2]!.textContent, "重新登录");
});

test("app.mjs starts sessions and only polls status while the accounts tab is active", () => {
  const source = readRenderer("app.mjs");
  assert.ok(source.includes('call("platforms:session-start"'));
  assert.ok(source.includes('call("platforms:session-status"'));
  assert.match(source, /state\.activeTab === "accounts"/);
  assert.match(source, /sessionPoller\.stop\(\)/);
  assert.match(source, /beforeunload/);
  assert.ok(source.includes("syncSessionPolling"));
  assert.ok(
    !/state:\s*["']idle["']/.test(source),
    "status errors must surface instead of being replaced with idle",
  );
});

// --- Slice 5: macOS Liquid Glass & v7 visual polish --------------------------

test("design tokens expose the ambient sky gradient and glass pill tokens", () => {
  const css = readRenderer("design-tokens.css");
  const sky = /--bg-ambient-sky\s*:\s*([^;]+);/i.exec(css);
  assert.ok(sky, "missing --bg-ambient-sky");
  const a = sky![1]!.indexOf("#d7eafb");
  const b = sky![1]!.indexOf("#e8f1fb");
  const c = sky![1]!.indexOf("#f4efe8");
  assert.ok(a >= 0 && b > a && c > b, "ambient sky stops must appear in order");
  for (const token of [
    "--glass-pill-bg",
    "--glass-pill-border",
    "--glass-pill-active",
    "--glass-pill-active-fg",
    "--glass-pill-active-shadow",
    "--glass-card-bg",
    "--glass-card-border",
    "--traffic-light-gutter",
  ]) {
    assert.match(css, new RegExp(`${token}\\s*:`), `missing ${token}`);
  }
  assert.doesNotMatch(css, /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b/i);
});

test("styles.css wires drag regions, glass pill, ambient sky, bento and disclosures", () => {
  const css = readRenderer("styles.css");
  for (const needle of [
    "-webkit-app-region: drag",
    "-webkit-app-region: no-drag",
    "backdrop-filter",
    "var(--bg-ambient-sky)",
    ".bento-grid",
    ".bento-card",
    ".settings-disclosure",
    ".workbench-grid",
    '.pill-tab[aria-selected="true"]',
    "cubic-bezier(0.22, 1, 0.36, 1)",
    ".chat-send",
  ]) {
    assert.ok(css.includes(needle), `styles.css missing ${needle}`);
  }
  assert.match(css, /\.chat-send\s*\{[^}]*border-radius:\s*var\(--radius-pill\)/);
  assert.match(css, /body\[data-platform="darwin"\][^{]*\{[^}]*var\(--traffic-light-gutter\)/);
  assert.match(css, /#workspace\s*\{[^}]*background-image:\s*var\(--bg-ambient-sky\)/);
  assert.match(css, /\.chat-message\s*\{[^}]*border-radius:\s*var\(--radius-card\)/);
});

test("index.html adds pill tabs, bento schedule, workbench and settings disclosures", () => {
  const html = readRenderer("index.html");
  assert.equal((html.match(/class="pill-tab"/g) ?? []).length, 4);
  for (const id of ["tab-today", "tab-workshop", "tab-schedule", "tab-accounts"]) {
    assert.match(html, new RegExp(`id="${id}"[^>]*class="pill-tab"`));
  }
  assert.ok((html.match(/<details class="settings-disclosure">/g) ?? []).length >= 3);
  assert.ok(html.includes('class="workbench-grid"'));
  for (const id of ["schedule-empty", "schedule-draft-count", "schedule-subagent-count"]) {
    assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.match(html, /id="btn-chat-send"[^>]*type="submit"/);
  assert.ok(html.includes("↑"), "chat send button must render a circular arrow");
  assert.ok(!/\bstyle\s*=/i.test(html), "no inline style attributes allowed");
  assert.ok(!/https?:\/\//i.test(html), "no remote URLs allowed");
});

test("app.mjs detects the platform and wires macOS keyboard shortcuts", () => {
  const source = readRenderer("app.mjs");
  for (const needle of [
    "document.body.dataset.platform",
    "navigator.platform",
    "metaKey",
    "ctrlKey",
    "keydown",
    "Escape",
    "isComposing",
    "keyCode === 229",
    "wireShortcuts",
    "setActiveTab",
    "renderTabs",
    "syncSessionPolling",
  ]) {
    assert.ok(source.includes(needle), `app.mjs missing ${needle}`);
  }
  assert.match(source, /state\.activeTab === "workshop"/);
  assert.match(source, /event\.key\.toLowerCase\(\) === "s"/);
  assert.match(source, /state\.selectedDraftId/);
});

// --- Slice 7: schedule week/list UI, batch push and X copy -------------------

function isoAt(year: number, month: number, day: number, hour = 9): string {
  return new Date(year, month - 1, day, hour, 0, 0).toISOString();
}

function localKey(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function scheduleItem(
  overrides: Record<string, unknown> & { id: string; draftId: string; platform: string },
): Record<string, unknown> {
  return {
    plannedAt: null,
    status: "draft",
    guardrailPassed: false,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

test("index.html exposes the slice 7 schedule, batch push and X copy controls", () => {
  const html = readRenderer("index.html");
  for (const id of [
    "btn-schedule-view-week",
    "btn-schedule-view-list",
    "schedule-week-view",
    "schedule-list-view",
    "schedule-week-label",
    "btn-schedule-prev-week",
    "btn-schedule-next-week",
    "schedule-week-grid",
    "schedule-list",
    "schedule-catchup",
    "schedule-create-form",
    "schedule-draft",
    "schedule-platform",
    "schedule-planned-at",
    "btn-schedule-create",
    "btn-schedule-save-draft",
    "schedule-status-line",
    "push-platforms",
    "btn-push-drafts-batch",
    "push-batch-status",
    "btn-copy-tweet",
    "tweet-status",
    "push-platform",
    "btn-push-drafts",
  ]) {
    assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.match(html, /id="schedule-catchup"[^>]*role="alert"/);
  assert.match(html, /id="schedule-catchup"[^>]*\bhidden\b/);
  assert.match(html, /id="btn-schedule-view-week"[^>]*aria-pressed="true"/);
  assert.match(html, /id="btn-schedule-view-list"[^>]*aria-pressed="false"/);
  assert.match(html, /id="push-platforms"[^>]*\bmultiple\b/);
  assert.match(html, /id="schedule-planned-at"[^>]*type="datetime-local"/);

  const platformSelect = html.slice(
    html.indexOf('id="schedule-platform"'),
    html.indexOf("</select>", html.indexOf('id="schedule-platform"')),
  );
  for (const value of ["wechat-mp", "xiaohongshu", "douyin", "x"]) {
    assert.ok(platformSelect.includes(`value="${value}"`), `missing schedule platform ${value}`);
  }
});

test("groupScheduleItems buckets planned items by local date and keeps drafts separate", async () => {
  const ui = await loadUiState();
  const items = [
    scheduleItem({
      id: "later",
      draftId: "draft-later",
      platform: "douyin",
      plannedAt: isoAt(2026, 12, 8, 15),
      status: "scheduled",
    }),
    scheduleItem({ id: "draft", draftId: "draft-only", platform: "x" }),
    scheduleItem({
      id: "early",
      draftId: "draft-early",
      platform: "wechat-mp",
      plannedAt: isoAt(2026, 12, 6, 8),
      status: "scheduled",
    }),
    scheduleItem({
      id: "same-day-early",
      draftId: "draft-morning",
      platform: "xiaohongshu",
      plannedAt: isoAt(2026, 12, 8, 9),
      status: "scheduled",
    }),
  ];

  const grouped = ui.groupScheduleItems(items);
  assert.deepEqual(grouped.days.map((day) => day.dateKey), [
    localKey(2026, 12, 6),
    localKey(2026, 12, 8),
  ]);
  assert.deepEqual(grouped.days[0]!.items.map((item) => item.id), ["early"]);
  assert.deepEqual(grouped.days[1]!.items.map((item) => item.id), ["same-day-early", "later"]);
  assert.deepEqual(grouped.unscheduled.map((item) => item.id), ["draft"]);
  assert.deepEqual(ui.groupScheduleItems([]), { days: [], unscheduled: [] });
});

test("buildScheduleWeek starts on Monday and labels the local week", async () => {
  const ui = await loadUiState();
  const items = [
    scheduleItem({
      id: "tuesday",
      draftId: "draft-1",
      platform: "wechat-mp",
      plannedAt: isoAt(2026, 12, 8, 10),
      status: "scheduled",
    }),
  ];
  const week = ui.buildScheduleWeek(isoAt(2026, 12, 10, 12), items);
  assert.equal(week.weekStart, localKey(2026, 12, 7));
  assert.equal(week.label, "2026年12月7日 – 13日");
  assert.equal(week.days.length, 7);
  assert.deepEqual(
    week.days.map((day) => day.weekday),
    ["周一", "周二", "周三", "周四", "周五", "周六", "周日"],
  );
  assert.equal(week.days[0]!.dateKey, localKey(2026, 12, 7));
  assert.equal(week.days[1]!.dateKey, localKey(2026, 12, 8));
  assert.deepEqual(week.days[1]!.items.map((item) => item.id), ["tuesday"]);
  assert.deepEqual(week.days[0]!.items, []);
});

test("schedule status labels and tones cover the five states", async () => {
  const ui = await loadUiState();
  assert.equal(ui.scheduleStatusLabel("draft"), "草稿");
  assert.equal(ui.scheduleStatusLabel("scheduled"), "已排期");
  assert.equal(ui.scheduleStatusLabel("ready_in_draftbox"), "已入草稿箱");
  assert.equal(ui.scheduleStatusLabel("completed"), "已完成");
  assert.equal(ui.scheduleStatusLabel("attention_needed"), "需处理");
  assert.equal(ui.scheduleStatusLabel("unknown"), "未知状态");
  assert.equal(ui.scheduleStatusTone("scheduled"), "brand");
  assert.equal(ui.scheduleStatusTone("ready_in_draftbox"), "ok");
  assert.equal(ui.scheduleStatusTone("attention_needed"), "error");
  assert.equal(ui.scheduleStatusTone("draft"), "muted");
  assert.equal(ui.scheduleStatusTone("unknown"), "muted");
});

test("renderScheduleWeek renders seven local day columns with a real empty day", async () => {
  const ui = await loadUiState();
  const document = makeFakeDocument();
  const container = makeFakeElement("div");
  const items = [
    scheduleItem({
      id: "tue",
      draftId: "draft-1",
      platform: "douyin",
      plannedAt: isoAt(2026, 12, 8, 10),
      status: "scheduled",
      title: "周二发布稿",
    }),
  ];
  ui.renderScheduleWeek(document, container, ui.buildScheduleWeek(isoAt(2026, 12, 9), items));

  assert.equal(container.children.length, 7);
  const tuesday = container.children[1]!;
  assert.equal(tuesday.className, "schedule-day");
  assert.equal(tuesday.children[0]!.children[0]!.textContent, "周二");
  const list = tuesday.children[1]!;
  assert.equal(list.className, "schedule-day-items");
  const row = list.children[0]!;
  assert.equal(row.children[0]!.textContent, "抖音");
  assert.equal(row.children[1]!.children[0]!.textContent, "周二发布稿");
  assert.equal(row.children[2]!.textContent, "已排期");
  assert.equal(container.children[0]!.children[1]!.className, "schedule-day-empty");
  assert.equal(container.children[0]!.children[1]!.textContent, "无排期");
});

test("renderScheduleList shows full actions and a real empty state", async () => {
  const ui = await loadUiState();
  const document = makeFakeDocument();
  const empty = makeFakeElement("ul");
  ui.renderScheduleList(document, empty, []);
  assert.equal(empty.children.length, 1);
  assert.equal(empty.children[0]!.className, "schedule-list-empty");
  assert.equal(empty.children[0]!.textContent, "暂无排期。");

  const container = makeFakeElement("ul");
  const items = [
    scheduleItem({
      id: "first",
      draftId: "draft-1",
      platform: "wechat-mp",
      plannedAt: isoAt(2026, 12, 6, 9, ),
      status: "attention_needed",
      title: "公众号稿",
    }),
    scheduleItem({ id: "draft", draftId: "draft-2", platform: "x" }),
  ];
  ui.renderScheduleList(document, container, items);
  assert.equal(container.children.length, 2);
  const row = container.children[0]!;
  assert.equal(row.children[0]!.textContent, "公众号");
  assert.equal(row.children[2]!.textContent, "需处理");
  const actions = row.children[3]!;
  assert.equal(actions.className, "schedule-actions");
  assert.deepEqual(actions.children.map((child) => child.tagName), ["input", "button", "button"]);
  assert.equal(actions.children[0]!.type, "datetime-local");
  assert.equal(actions.children[1]!.dataset.action, "reschedule");
  assert.equal(actions.children[1]!.dataset.scheduleId, "first");
  assert.equal(actions.children[2]!.dataset.action, "complete");
  assert.equal(container.children[1]!.children[1]!.children[1]!.textContent, "未设时间");
});

test("renderDraftBatchResults summarizes per-platform outcomes with warning counts", async () => {
  const ui = await loadUiState();
  const document = makeFakeDocument();
  const container = makeFakeElement("div");
  ui.renderDraftBatchResults(document, container, [
    { platform: "wechat-mp", status: "pushed" },
    {
      platform: "douyin",
      status: "session_expired",
      errorCode: "SESSION_EXPIRED",
    },
    {
      platform: "xiaohongshu",
      status: "guardrail_blocked",
      warnings: [{ code: "MEDIA_SESSION_UNAVAILABLE", src: "local://a.png" }],
    },
    { platform: "x", status: "copy_required" },
  ]);

  assert.equal(container.children[0]!.textContent, "批量结果：成功 1 / 共 4");
  assert.equal(container.children[1]!.dataset.status, "pushed");
  assert.equal(container.children[1]!.children[0]!.textContent, "公众号");
  assert.equal(container.children[1]!.children[1]!.textContent, "已入草稿箱");
  assert.equal(container.children[2]!.children[1]!.textContent, "会话过期");
  assert.equal(container.children[2]!.children[2]!.textContent, "SESSION_EXPIRED");
  assert.equal(container.children[3]!.children[2]!.textContent, "提醒 1 项");
  assert.equal(container.children[4]!.children[1]!.textContent, "需复制到 X");

  const blank = makeFakeElement("div");
  ui.renderDraftBatchResults(document, blank, []);
  assert.equal(blank.children.length, 1);
  assert.equal(blank.children[0]!.textContent, "尚未批量推送。");
});

test("app.mjs wires schedule and batch push channels and localizes new errors", () => {
  const source = readRenderer("app.mjs");
  for (const needle of [
    'call("schedule:list"',
    'call("schedule:create"',
    'call("schedule:reschedule"',
    'call("schedule:complete"',
    'call("studio:push-drafts-batch"',
    'call("x:copy-compliant-tweet"',
    "renderScheduleWeek",
    "renderScheduleList",
    "renderDraftBatchResults",
    "buildScheduleWeek",
    "loadSchedule",
    "wireSchedule",
  ]) {
    assert.ok(source.includes(needle), `app.mjs missing ${needle}`);
  }
  for (const code of [
    "SCHEDULE_NOT_FOUND",
    "SCHEDULE_INVALID",
    "TWEET_EMPTY",
    "COMPOSER_UNAVAILABLE",
  ]) {
    assert.ok(source.includes(code), `app.mjs missing ${code} error text`);
  }
  assert.match(source, /state\.activeTab === "schedule"/);
  assert.ok(!source.includes("fetch("), "renderer must not call fetch directly");
  assert.ok(!source.includes("studio:publish"), "no publish channel allowed");
});

test("styles.css styles the schedule grid and batch results with design tokens", () => {
  const css = readRenderer("styles.css");
  for (const needle of [
    ".schedule-week-grid",
    ".schedule-day",
    ".schedule-item",
    ".schedule-status",
    ".schedule-actions",
    ".schedule-reschedule-input",
    ".schedule-catchup",
    ".batch-result",
    ".batch-status",
  ]) {
    assert.ok(css.includes(needle), `styles.css missing ${needle}`);
  }
  assert.ok(css.includes("var(--brand-blue)"));
  assert.ok(css.includes("var(--status-green)"));
  assert.ok(css.includes("var(--status-danger)"));
  assert.ok(css.includes("var(--text-muted)"));
});

test("scheduleCatchUpSummary counts overdue scheduled items even after reminders fire", async () => {
  const ui = await loadUiState();
  const now = isoAt(2026, 12, 6, 12);
  const items = [
    scheduleItem({
      id: "hour-ago",
      draftId: "draft-1",
      platform: "wechat-mp",
      plannedAt: isoAt(2026, 12, 6, 11),
      status: "scheduled",
      remindedAt: "2026-12-06T11:01:00.000Z",
    }),
    scheduleItem({
      id: "day-ago",
      draftId: "draft-2",
      platform: "douyin",
      plannedAt: isoAt(2026, 12, 5, 11),
      status: "scheduled",
    }),
    scheduleItem({
      id: "future",
      draftId: "draft-3",
      platform: "x",
      plannedAt: isoAt(2026, 12, 6, 13),
      status: "scheduled",
    }),
    scheduleItem({
      id: "done",
      draftId: "draft-4",
      platform: "xiaohongshu",
      plannedAt: isoAt(2026, 12, 6, 10),
      status: "completed",
    }),
  ];
  assert.deepEqual(ui.scheduleCatchUpSummary(items, now), {
    count: 1,
    message: "您有 1 条定时创作计划已到时间",
  });
  assert.deepEqual(ui.scheduleCatchUpSummary([], now), { count: 0, message: null });
  assert.deepEqual(ui.scheduleCatchUpSummary(items, "not-a-date"), { count: 0, message: null });
});

test("syncScheduleEmptyState hides the empty card only when real schedules exist", async () => {
  const ui = await loadUiState();
  const card = makeFakeElement("article");
  ui.syncScheduleEmptyState(card, []);
  assert.equal(card.hidden, false);
  ui.syncScheduleEmptyState(card, [scheduleItem({ id: "a", draftId: "d", platform: "x" })]);
  assert.equal(card.hidden, true);
  ui.syncScheduleEmptyState(card, []);
  assert.equal(card.hidden, false);
  assert.equal(ui.syncScheduleEmptyState(null as unknown as FakeElement, []), null);
});

// --- Slice 8: BYOK presets, local drafts, real login and X composer ----------

test("llmPreset returns exact BYOK endpoints for the three presets", async () => {
  const ui = await loadUiState();
  assert.deepEqual(ui.llmPreset("deepseek"), {
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
  });
  assert.deepEqual(ui.llmPreset("openai"), {
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
  });
  assert.deepEqual(ui.llmPreset("ollama"), {
    baseUrl: "http://127.0.0.1:11434/v1",
    model: "qwen2.5",
    apiKey: "ollama",
  });
  assert.equal(ui.llmPreset("unknown"), null);
  assert.equal(ui.llmPreset(""), null);
});

test("index.html exposes the local draft and BYOK preset/test controls", () => {
  const html = readRenderer("index.html");
  for (const id of [
    "btn-new-draft",
    "draft-status-line",
    "llm-preset-deepseek",
    "llm-preset-openai",
    "llm-preset-ollama",
    "btn-llm-test",
    "llm-test-status",
  ]) {
    assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.match(html, /id="btn-new-draft"[^>]*>新建草稿</);
  assert.match(html, /id="llm-test-status"[^>]*role="status"/);
  for (const label of ["DeepSeek", "OpenAI", "Ollama 本地", "测试连接"]) {
    assert.ok(html.includes(label), `missing label ${label}`);
  }
});

test("app.mjs creates drafts, probes LLM, logs in via session-start, and opens X composer", () => {
  const source = readRenderer("app.mjs");
  assert.ok(source.includes('call("drafts:create"'));
  assert.ok(source.includes('call("llm:test-connection"'));
  assert.ok(source.includes('call("x:open-composer"'));
  assert.ok(source.includes("startSession(platform.id)"));
  assert.ok(source.includes("llmPreset"));
  assert.ok(source.includes("btn-new-draft"));
  assert.ok(source.includes("draft-status-line"));
  assert.ok(source.includes("llm-preset-deepseek"));
  assert.ok(source.includes("llm-preset-openai"));
  assert.ok(source.includes("llm-preset-ollama"));
  assert.ok(source.includes("btn-llm-test"));
  assert.ok(source.includes("llm-test-status"));
  assert.ok(!source.includes('call("platforms:qr-login"'), "login must not use static qr-login");
  for (const banned of [
    "innerHTML",
    "outerHTML",
    "insertAdjacentHTML",
    "eval(",
    "new Function",
    "document.write",
  ]) {
    assert.ok(!source.includes(banned), `banned DOM API ${banned}`);
  }
});

test("new UI styles use design tokens only and never raw colors", () => {
  const css = readRenderer("styles.css");
  assert.ok(css.includes(".platform-actions"));
  assert.ok(css.includes(".llm-preset-row"));
  const colorLiteral = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;
  assert.ok(!colorLiteral.test(css), "styles.css contains a raw hex color");
  assert.ok(!/\b(?:rgba?|hsla?)\s*\(/i.test(css), "styles.css contains a functional color");
  assert.doesNotMatch(css, /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b/i);
});
