import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import type { CreatorState } from "../apps/desktop/src/shared/creator-tools.ts";
import { call } from "../apps/desktop/src/renderer-react/ipc.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const RENDERER = path.join(ROOT, "apps/desktop/src/renderer-react");
const RAW_COLOR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/i;
const ORANGE = /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b/i;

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

type CreatorToolsOp =
  | { op: "read" }
  | { op: "settings"; memoryEnabled?: boolean; searchMode?: CreatorState["searchMode"]; searchProvider?: CreatorState["searchProvider"]; key?: string }
  | { op: "toggle"; id: string; enabled: boolean }
  | { op: "import"; markdown: string }
  | { op: "remove"; id: string }
  | { op: "remember"; text: string; kind: "profile" | "note"; id?: string }
  | { op: "forget"; id: string };

function installMockBridge(handler: (channel: string, payload: unknown) => Promise<unknown>): void {
  (globalThis as { window?: unknown }).window = {
    creatorhub: { invoke: handler },
  };
}

function clearMockBridge(): void {
  delete (globalThis as { window?: unknown }).window;
}

test("clean-slate IPC bridge sends all 7 creator:tools ops and unwraps CreatorState", async () => {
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
      const state = await call<CreatorState>("creator:tools", op);
      assert.equal(state.searchProvider, "wiki");
    }
    assert.equal(calls.length, 7);
    assert.ok(calls.every((entry) => entry.channel === "creator:tools"));
  } finally {
    clearMockBridge();
  }
});

test("clean-slate IPC bridge surfaces structured IPC errors cleanly", async () => {
  installMockBridge(async () => ({ ok: false, error: { message: "无效的 SKILL.md 格式" } }));
  try {
    await assert.rejects(
      () => call<CreatorState>("creator:tools", { op: "import", markdown: "" }),
      /无效的 SKILL\.md 格式/,
    );
  } finally {
    clearMockBridge();
  }
});

test("clean-slate Tools and Avatar drawers enforce token rules and reuse MCP IPC", () => {
  const files = [
    "ui/drawers/ToolsDrawer.tsx",
    "ui/drawers/AvatarDrawer.tsx",
    "ui/drawers/SettingsDrawer.tsx",
    "ui/AppShell.tsx",
  ];
  for (const rel of files) {
    const source = fs.readFileSync(path.join(RENDERER, rel), "utf8");
    const lines = source.split("\n").length;
    assert.ok(lines <= 400, `${rel} exceeds 400 LOC (${lines})`);
    assert.equal(RAW_COLOR.test(source), false, `${rel} contains raw color`);
    assert.equal(ORANGE.test(source), false, `${rel} contains banned orange`);
    assert.equal(/catch\s*(\([^)]*\))?\s*\{\s*\}/.test(source), false, `${rel} has an empty catch`);
  }

  const tools = fs.readFileSync(path.join(RENDERER, "ui/drawers/ToolsDrawer.tsx"), "utf8");
  for (const token of [
    "creator:tools", "mcp:list-servers", "mcp:test-connection", "mcp:save-server",
    "mcp:remove-server", "Skills 技能", "MCP 服务器", "只读", "Computer Use 焦点检查",
    "studio:works", "focus-token",
  ]) {
    assert.ok(tools.includes(token), `ToolsDrawer missing ${token}`);
  }

  const avatar = fs.readFileSync(path.join(RENDERER, "ui/drawers/AvatarDrawer.tsx"), "utf8");
  for (const token of ["creator:tools", "remember", "forget", "settings", "memoryEnabled", "accountKey"]) {
    assert.ok(avatar.includes(token), `AvatarDrawer missing ${token}`);
  }

  const shell = fs.readFileSync(path.join(RENDERER, "ui/AppShell.tsx"), "utf8");
  assert.ok(shell.includes("<SettingsDrawer"), "AppShell must host SettingsDrawer");
  assert.ok(shell.includes("<ToolsDrawer"), "AppShell must host ToolsDrawer");
  assert.ok(shell.includes("<AvatarDrawer"), "AppShell must host AvatarDrawer");
});
