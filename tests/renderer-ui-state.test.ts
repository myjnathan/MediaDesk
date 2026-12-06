import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { IPC_CHANNELS } from "../apps/desktop/src/shared/ipc-contract.ts";
import {
  MAX_CHAT_MESSAGES,
  appendChatMessage,
  chatReplyFrom,
  createPoller,
  replyIdentity,
  replyTone,
  subagentLabel,
} from "../apps/desktop/src/renderer-react/domain/chat.ts";
import {
  clearDraftSelection,
  createEditorState,
  editorValues,
  markEditorSaved,
  selectDraft,
  setEditorContent,
} from "../apps/desktop/src/renderer-react/domain/editor.ts";
import {
  buildPresetConfig,
  mcpServerSummaryLabel,
  missingPresetField,
} from "../apps/desktop/src/renderer-react/domain/mcp.ts";
import {
  activeSubagentCount,
  billingText,
  chatContextLabel,
  draftMeta,
  draftTitle,
  editorContextLabel,
  styleCapsuleText,
  subagentSummary,
} from "../apps/desktop/src/renderer-react/domain/snapshot.ts";
import {
  cardRenderStatus,
  connectionStatusText,
  exportStatus,
  guardrailSummary,
  guardrailTone,
  mcpConnectionResultText,
  mcpToolLabel,
  wechatCopyStatus,
  wechatSourceStatus,
} from "../apps/desktop/src/renderer-react/domain/studio.ts";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const SHELL_DIR = path.join(REPO_ROOT, "apps/desktop/src/renderer-react");

function readShell(relative: string): string {
  return fs.readFileSync(path.join(SHELL_DIR, relative), "utf8");
}

function makeTimers() {
  let callback: (() => void) | null = null;
  let handle = 0;
  return {
    setInterval(fn: () => void): number {
      callback = fn;
      handle += 1;
      return handle;
    },
    clearInterval(activeHandle: number): void {
      if (activeHandle === handle) callback = null;
    },
    tick(): void {
      callback?.();
    },
    isActive(): boolean {
      return callback !== null;
    },
  };
}

function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

test("editor domain selects, edits, saves and clears drafts purely", () => {
  const state = createEditorState();
  assert.equal(state.selectedDraftId, null);
  assert.equal(state.editorContent, "");
  assert.equal(state.editorTitle, "");
  assert.equal(state.editorDirty, false);

  const selected = selectDraft(state, { id: "draft_1", title: "原标题", markdown: "# 原正文" });
  assert.equal(selected.selectedDraftId, "draft_1");
  assert.equal(selected.editorTitle, "原标题");
  assert.equal(selected.editorContent, "# 原正文");
  assert.equal(selected.editorDirty, false);
  assert.equal(state.selectedDraftId, null);

  const dirty = setEditorContent(selected, "# 新正文", "新标题");
  assert.equal(dirty.editorContent, "# 新正文");
  assert.equal(dirty.editorTitle, "新标题");
  assert.equal(dirty.editorDirty, true);
  assert.equal(selected.editorDirty, false);
  assert.deepEqual(editorValues(dirty), { title: "新标题", markdown: "# 新正文" });

  const saved = markEditorSaved(dirty, { content: "# 新正文", title: "新标题" });
  assert.equal(saved.editorDirty, false);
  assert.equal(saved.editorContent, "# 新正文");

  const untouched = markEditorSaved(dirty, null);
  assert.equal(untouched.editorContent, "# 新正文");
  assert.equal(untouched.editorDirty, false);

  const cleared = clearDraftSelection(dirty);
  assert.equal(cleared.selectedDraftId, null);
  assert.equal(cleared.editorContent, "");
  assert.equal(cleared.editorTitle, "");
  assert.equal(cleared.editorDirty, false);
});

test("subagent labels map Chinese states and tones", () => {
  assert.deepEqual(subagentLabel({ type: "chat-reply", state: "running" }), {
    typeText: "对话",
    stateText: "运行中",
    tone: "running",
  });
  assert.deepEqual(subagentLabel({ type: "chat-reply", state: "failed" }), {
    typeText: "对话",
    stateText: "失败",
    tone: "error",
  });
  assert.deepEqual(subagentLabel({ type: "echo", state: "succeeded" }), {
    typeText: "回声",
    stateText: "已完成",
    tone: "ok",
  });
  assert.equal(subagentLabel({ type: "x", state: "cancelled" }).stateText, "已取消");
  assert.deepEqual(subagentLabel({ type: "guardrail", state: "succeeded" }), {
    typeText: "合规预检",
    stateText: "已完成",
    tone: "ok",
  });
});

test("chat history caps at 200 and only surfaces succeeded replies", () => {
  const messages = Array.from({ length: 205 }, (_, index) => ({
    role: "user" as const,
    text: `m${index}`,
  })).reduce<Array<{ role: "user" | "assistant"; text: string }>>(
    (acc, message) => appendChatMessage(acc, message),
    [],
  );
  assert.equal(messages.length, MAX_CHAT_MESSAGES);
  assert.equal(messages[0]!.text, "m5");
  assert.equal(messages[199]!.text, "m204");

  assert.equal(chatReplyFrom({ state: "succeeded", result: { reply: "你好" } }), "你好");
  assert.equal(chatReplyFrom({ state: "failed", result: { reply: "x" } }), null);
  assert.equal(chatReplyFrom({ state: "succeeded", result: { other: 1 } }), null);
  assert.equal(chatReplyFrom({ state: "running" }), null);
});

test("structured LLM diagnostics render as error-toned chat replies", () => {
  assert.equal(replyTone("【LLM_AUTH_FAILED】DeepSeek 拒绝了 API Key"), "error");
  assert.equal(replyTone("【LLM_RATE_LIMITED】请求频率受限"), "error");
  assert.equal(replyTone("【MISSING_API_KEY】请先配置"), "error");
  assert.equal(replyTone("改写已完成。"), undefined);
  assert.equal(replyTone("【引用】正常内容"), undefined);
});

test("reply identity separates a new session from a reused coordinator id", () => {
  const previous = {
    id: "sub_1",
    type: "chat-reply",
    state: "succeeded",
    createdAt: "2026-12-06T01:00:00.000Z",
  };
  const current = { ...previous, createdAt: "2026-12-06T02:00:00.000Z" };
  assert.notEqual(replyIdentity(previous), replyIdentity(current));
  assert.equal(replyIdentity(previous), replyIdentity({ ...previous }));
  assert.equal(replyIdentity({}), "|");
});

test("createPoller keeps polling after one failure and stops cleanly", async () => {
  const timers = makeTimers();
  let calls = 0;
  const seen: unknown[] = [];
  const poller = createPoller(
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
  const timers = makeTimers();
  let calls = 0;
  let release: (value: unknown) => void = () => undefined;
  const pending = new Promise<unknown>((resolve) => {
    release = resolve;
  });
  const seen: unknown[] = [];
  const errors: unknown[] = [];
  const poller = createPoller(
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

test("MCP preset helpers build configs and report missing required fields", () => {
  const notionRemote = {
    id: "notion-remote",
    label: "Notion (远程)",
    transport: "streamableHttp" as const,
    fields: [
      { key: "url", label: "远程地址", kind: "text" as const, required: true },
      { key: "Authorization", label: "Token", kind: "secret" as const, required: true },
    ],
  };
  const built = buildPresetConfig(notionRemote, {
    url: "https://mcp.notion.com/mcp",
    Authorization: "secret_1",
  });
  assert.equal(built.id, "notion-remote");
  assert.equal(built.name, "Notion (远程)");
  assert.equal(built.transport, "streamableHttp");
  assert.equal(built.url, "https://mcp.notion.com/mcp");
  assert.deepEqual(built.headers, { Authorization: "secret_1" });

  assert.equal(missingPresetField(notionRemote, { Authorization: "x" }), "远程地址");
  assert.equal(missingPresetField(notionRemote, { url: "u", Authorization: "x" }), null);

  const filesystem = buildPresetConfig(
    {
      id: "filesystem",
      label: "",
      transport: "stdio" as const,
      fields: [{ key: "path", label: "目录", kind: "path" as const, required: true }],
    },
    { path: "/tmp/notes" },
  );
  assert.equal(filesystem.command, "npx");
  assert.deepEqual(filesystem.args, ["-y", "@modelcontextprotocol/server-filesystem", "/tmp/notes"]);

  assert.equal(
    mcpServerSummaryLabel({ name: "Notion", transport: "http", configured: true }),
    "Notion · http · 已配置",
  );
  assert.equal(
    mcpServerSummaryLabel({ name: "Docs", transport: "stdio", configured: false }),
    "Docs · stdio · 未配置",
  );
});

test("snapshot helpers format billing, drafts and context labels", () => {
  assert.equal(billingText("pro", 12), "Pro · 剩余 12");
  assert.equal(billingText(undefined, undefined), "Free · 剩余 0");

  const records = [
    { id: "a", type: "chat-reply", state: "running" as const, createdAt: "2026-12-06T00:00:00Z" },
    { id: "b", type: "echo", state: "queued" as const, createdAt: "2026-12-06T00:00:00Z" },
    { id: "c", type: "echo", state: "succeeded" as const, createdAt: "2026-12-06T00:00:00Z" },
  ];
  assert.equal(activeSubagentCount(records), 2);
  assert.equal(subagentSummary(records), "运行中 2 / 全部 3");

  assert.equal(draftTitle({ id: "d", title: "标题" } as never), "标题");
  assert.equal(draftTitle(null), "未命名");
  assert.equal(draftMeta({ source: "notion", status: "draft" } as never), "notion · draft");

  assert.equal(styleCapsuleText(true), "STYLE.md · 已保存");
  assert.equal(styleCapsuleText(false), "STYLE.md");
  assert.equal(editorContextLabel(null, ""), "未选择草稿");
  assert.equal(editorContextLabel("d", "标题"), "改稿：标题");
  assert.equal(chatContextLabel(null, ""), "对话");
  assert.equal(chatContextLabel("d", ""), "改稿：未命名");
});

test("studio helpers translate guardrail, render, export and MCP results", () => {
  assert.equal(guardrailTone({ severity: "block" }), "block");
  assert.equal(guardrailTone({ severity: "warn" }), "warn");
  assert.deepEqual(
    guardrailSummary({ ok: true, counts: { block: 0, warn: 2 } } as never),
    { text: "阻断 0 项，提醒 2 项。", tone: "ok" },
  );
  assert.deepEqual(
    cardRenderStatus({ captured: true, pages: [{}, {}] } as never),
    { text: "共 2 页，已生成 PNG。", tone: "ok" },
  );
  assert.equal(
    cardRenderStatus({ captured: false, pages: [{}] } as never).text,
    "共 1 页，PNG 需桌面运行。",
  );
  assert.deepEqual(wechatSourceStatus({} as never), { text: "已生成公众号 HTML。", tone: "ok" });
  assert.match(wechatCopyStatus([]).text, /已复制公众号排版/);
  assert.match(wechatCopyStatus([{ code: "a" }, { code: "b" }]).text, /2 条提示/);

  assert.deepEqual(exportStatus({ cancelled: true } as never), {
    text: "已取消导出。",
    tone: "",
    path: null,
  });
  assert.deepEqual(
    exportStatus({ cancelled: false, pageCount: 3, directory: "/out", zipPath: "/out/c.zip" } as never),
    { text: "已导出 3 页到 /out", tone: "ok", path: "/out/c.zip" },
  );

  assert.equal(connectionStatusText("connected"), "已连接");
  assert.equal(connectionStatusText("auth_failed"), "认证失败 (401)");
  assert.equal(mcpConnectionResultText("connected", 4), "已连接 · 发现 4 个只读工具");
  assert.equal(mcpConnectionResultText("timeout", 0), "连接超时");
  assert.equal(mcpToolLabel({ name: "search", enabled: false }), "search（Pull-Only 阻断）");
  assert.equal(mcpToolLabel({ name: "search", enabled: true }), "search");
});

function collectSources(dir: string): string[] {
  const found: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...collectSources(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) found.push(full);
  }
  return found;
}

test("React renderer only calls allowlisted IPC channels and never publishes", () => {
  const known = new Set<string>(IPC_CHANNELS);
  const files = collectSources(SHELL_DIR);
  let matched = 0;
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    for (const match of source.matchAll(/call(?:<[^>]+>)?\("([a-z]+:[a-z-]+)"/g)) {
      matched += 1;
      assert.ok(known.has(match[1]!), `${path.basename(file)} calls unknown channel ${match[1]}`);
    }
    assert.ok(!source.includes("studio:publish"), `${file} references the publish channel`);
  }
  assert.ok(matched > 0, "expected the renderer to call allowlisted IPC channels");
  assert.ok(known.has("studio:export-cards"));
  assert.ok(known.has("schedule:reschedule"));
  assert.ok(known.has("mcp:list-servers"));
});
