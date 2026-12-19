import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import type { CreatorState } from "../apps/desktop/src/shared/creator-tools.ts";
import {
  invokeCreatorTools,
  type CreatorToolsOp,
} from "../apps/desktop/src/renderer-react/components/extensions/creator-tools-api.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const EXT_DIR = path.join(ROOT, "apps/desktop/src/renderer-react/components/extensions");
const EXT_CSS = path.join(ROOT, "apps/desktop/src/renderer-react/styles/extension-center.css");
const RAW_COLOR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/i;

const SAMPLE_STATE: CreatorState = {
  skills: [
    {
      id: "xhs-style",
      name: "小红书笔记",
      description: "轻盈分段与真实标签规范",
      enabled: true,
      builtin: true,
      source: "builtin",
      body: "# 小红书笔记\n保持真实克制。",
    },
  ],
  memoryEnabled: true,
  memories: [
    { id: "m1", kind: "profile", text: "偏好冷静克制的中文表达", at: "2026-12-19" },
  ],
  searchMode: "auto",
  searchProvider: "wiki",
  hasKey: false,
};

function installMockBridge(handler: (channel: string, payload: unknown) => Promise<unknown>): void {
  (globalThis as { window?: unknown }).window = {
    creatorhub: { invoke: handler },
  };
}

function clearMockBridge(): void {
  delete (globalThis as { window?: unknown }).window;
}

test("invokeCreatorTools sends all 7 creator:tools ops and unwraps CreatorState", async () => {
  const calls: Array<{ channel: string; payload: unknown }> = [];
  installMockBridge(async (channel, payload) => {
    calls.push({ channel, payload });
    return { ok: true, data: SAMPLE_STATE };
  });

  try {
    const ops: CreatorToolsOp[] = [
      { op: "read" },
      { op: "settings", searchMode: "auto", searchProvider: "deepseek", key: "test-key" },
      { op: "toggle", id: "xhs-style", enabled: false },
      { op: "import", markdown: "# 自定义技能\n正文" },
      { op: "remove", id: "custom-1" },
      { op: "remember", text: "目标受众为创作者", kind: "profile" },
      { op: "forget", id: "m1" },
    ];
    for (const op of ops) {
      const state = await invokeCreatorTools(op);
      assert.equal(state.searchProvider, "wiki");
    }
    assert.equal(calls.length, 7);
    assert.ok(calls.every((entry) => entry.channel === "creator:tools"));
  } finally {
    clearMockBridge();
  }
});

test("invokeCreatorTools surfaces structured IPC errors cleanly", async () => {
  installMockBridge(async () => ({ ok: false, error: { message: "无效的 SKILL.md 格式" } }));
  try {
    await assert.rejects(() => invokeCreatorTools({ op: "import", markdown: "" }), /无效的 SKILL\.md 格式/);
  } finally {
    clearMockBridge();
  }
});

test("Extension Center components and styles enforce DeepSeek minimalism, wiki/deepseek/brave search, MCP reuse, and token rules", () => {
  const files = [
    path.join(EXT_DIR, "creator-tools-api.ts"),
    path.join(EXT_DIR, "ExtensionCenter.tsx"),
    path.join(EXT_DIR, "ExtensionSkillsTab.tsx"),
    path.join(EXT_DIR, "ExtensionSearchTab.tsx"),
    path.join(EXT_DIR, "ExtensionMemoryTab.tsx"),
  ];
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    const lines = source.split("\n").length;
    assert.ok(lines <= 400, `${path.basename(file)} exceeds 400 LOC (${lines})`);
    assert.equal(RAW_COLOR.test(source), false, `${path.basename(file)} contains raw color`);
    assert.equal(/\bstyle=\{\{/.test(source), false, `${path.basename(file)} uses inline style`);
  }

  const center = fs.readFileSync(path.join(EXT_DIR, "ExtensionCenter.tsx"), "utf8");
  assert.ok(center.includes("<McpDrawer />"), "Extension Center must reuse existing McpDrawer");

  const search = fs.readFileSync(path.join(EXT_DIR, "ExtensionSearchTab.tsx"), "utf8");
  assert.ok(search.includes('"wiki"'), "wiki default keyless provider required");
  assert.ok(search.includes('"deepseek"'), "deepseek provider required");
  assert.ok(search.includes('"brave"'), "brave provider required");
  assert.equal(search.includes('"bing"'), false, "bing must be replaced by deepseek");
  assert.ok(search.includes('setKeyInput("")'), "switching provider must clear the key form");
  assert.ok(search.includes("计费"), "search UI must include billing notice");

  const titlebar = fs.readFileSync(
    path.join(ROOT, "apps/desktop/src/renderer-react/components/TitleBar.tsx"),
    "utf8",
  );
  assert.ok(titlebar.includes('id="btn-extension-center"'), "TitleBar must expose extension center trigger");

  const app = fs.readFileSync(path.join(ROOT, "apps/desktop/src/renderer-react/App.tsx"), "utf8");
  assert.ok(app.includes("<ExtensionCenter"), "App must host ExtensionCenter");

  const css = fs.readFileSync(EXT_CSS, "utf8");
  assert.equal(RAW_COLOR.test(css), false, "extension-center.css contains raw color");
});
