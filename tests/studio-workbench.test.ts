import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { TAB_DEFINITIONS } from "../apps/desktop/src/renderer-react/tab-config.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const RENDERER = path.join(ROOT, "apps/desktop/src/renderer-react");
const RAW_COLOR = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b|\b(?:rgba?|hsla?)\s*\(/i;
const ORANGE = /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b/i;

function source(relative: string): string {
  return fs.readFileSync(path.join(RENDERER, relative), "utf8");
}

function exists(relative: string): boolean {
  return fs.existsSync(path.join(RENDERER, relative));
}

function story(relative: string): string {
  return source("story/" + relative);
}

test("U01-01 top navigation exposes four areas: 创作/资料/作品/任务", () => {
  assert.deepEqual(
    TAB_DEFINITIONS.map((tab) => tab.id),
    ["workshop", "sources", "today", "schedule"],
  );
  assert.deepEqual(
    TAB_DEFINITIONS.map((tab) => tab.label),
    ["创作", "资料", "作品", "任务"],
  );
});

test("U01-01 left conversation pane stays mounted across tabs and settings", () => {
  assert.equal(exists("story/StudioConversationPane.tsx"), true, "missing StudioConversationPane.tsx");
  assert.equal(exists("story/StudioSplitter.tsx"), true, "missing StudioSplitter.tsx");
  const studio = story("Studio.tsx");
  const view = story("StoryDesk.tsx") + story("StoryDeskView.tsx");
  assert.match(studio, /<StoryDesk[\s>]/, "Studio must keep StoryDesk mounted");
  assert.equal(
    /hidden=\{\s*tab\s*!==\s*["']workshop["']\s*\}/.test(studio),
    false,
    "Studio must not hide the whole workshop when switching tabs",
  );
  assert.match(view, /<StudioConversationPane/);
  assert.match(view, /<StudioSplitter/);
  const splitter = story("StudioSplitter.tsx");
  assert.match(splitter, /role="separator"/);
  assert.match(splitter, /aria-valuemin/);
  assert.match(splitter, /aria-valuemax/);
  assert.match(splitter, /ArrowLeft/);
  assert.match(splitter, /ArrowRight/);
  assert.ok(splitter.includes("24") && splitter.includes("48"));
});

test("U01-01 avatar menu and 3-mode switcher exist", () => {
  assert.equal(exists("story/StudioAvatarMenu.tsx"), true, "missing StudioAvatarMenu.tsx");
  const avatar = story("StudioAvatarMenu.tsx");
  for (const label of ["个人信息", "它了解的我", "待我处理", "身份切换"]) {
    assert.ok(avatar.includes(label), `StudioAvatarMenu missing ${label}`);
  }
  assert.ok(avatar.includes("invokeCreatorTools") || avatar.includes("creator:tools"), "avatar memory must use creator:tools");
  assert.ok(avatar.includes("useCreatorAccountStore"), "avatar identity switch must use creator-account-store");
  assert.equal(exists("story/StudioModeBar.tsx"), true, "missing StudioModeBar.tsx");
  const modes = story("StudioModeBar.tsx");
  for (const label of ["A 默认创作", "B 专注编辑", "C 发布前预览"]) {
    assert.ok(modes.includes(label), `StudioModeBar missing ${label}`);
  }
  assert.ok(modes.includes("锁定标题"));
  const studio = story("Studio.tsx");
  assert.ok(studio.includes("StudioAvatarMenu"));
  assert.ok(
    [studio, story("StoryDesk.tsx"), story("StoryDeskView.tsx"), story("StoryStage.tsx")]
      .some((text) => text.includes("StudioModeBar")),
  );
});

test("U01-01 settings gear and sources pane contracts exist", () => {
  assert.equal(exists("story/StudioSettingsDialog.tsx"), true, "missing StudioSettingsDialog.tsx");
  const dialog = story("StudioSettingsDialog.tsx");
  assert.ok(dialog.includes("AccountsPane"));
  assert.ok(dialog.includes("md-settings"));
  const accounts = source("panes/AccountsPane.tsx");
  for (const label of ["API 与密钥", "平台账号", "工具与扩展", "外观"]) {
    assert.ok(accounts.includes(label), `AccountsPane missing ${label}`);
  }
  assert.equal(exists("panes/SourcesPane.tsx"), true, "missing SourcesPane.tsx");
  const sources = source("panes/SourcesPane.tsx");
  assert.ok(sources.includes("story-attach"), "SourcesPane must keep story-attach working across tabs");
});

test("U01-01 workspace store keeps modes and splitter bounds", async () => {
  const mod = await import("../apps/desktop/src/renderer-react/story/studio-store.ts");
  const store = mod.useStudioStore;
  assert.equal(store.getState().mode, "A");
  store.getState().setMode("B");
  assert.equal(store.getState().mode, "B");
  store.getState().setMode("C");
  assert.equal(store.getState().mode, "C");
  store.getState().setConversationWidth(10);
  assert.equal(store.getState().conversationWidth, 24);
  store.getState().setConversationWidth(90);
  assert.equal(store.getState().conversationWidth, 48);
  store.getState().setConversationWidth(33);
  assert.equal(store.getState().conversationWidth, 33);
  store.getState().setMode("A");
});

test("U01-01 mode shortcuts 1/2/3 ignore typing and dialogs", async () => {
  const mod = await import("../apps/desktop/src/renderer-react/story/mode-shortcuts.ts");
  const base = {
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    tagName: "BODY",
    isContentEditable: false,
    dialogOpen: false,
  };
  assert.equal(mod.modeForKey("1", base), "A");
  assert.equal(mod.modeForKey("2", base), "B");
  assert.equal(mod.modeForKey("3", base), "C");
  assert.equal(mod.modeForKey("4", base), null);
  for (const tagName of ["INPUT", "TEXTAREA", "SELECT"]) {
    assert.equal(mod.modeForKey("2", { ...base, tagName }), null);
  }
  assert.equal(mod.modeForKey("2", { ...base, tagName: "DIV", isContentEditable: true }), null);
  assert.equal(mod.modeForKey("2", { ...base, dialogOpen: true }), null);
  assert.equal(mod.modeForKey("1", { ...base, metaKey: true }), null);
  assert.equal(mod.modeForKey("1", { ...base, ctrlKey: true }), null);
  assert.equal(mod.modeForKey("1", { ...base, altKey: true }), null);
});

test("U01-01 blank launch shows clean empty canvas without example artwork preload", () => {
  const desk = story("StoryDesk.tsx") + story("StoryDeskView.tsx");
  assert.ok(desk.includes("md-empty"), "empty canvas must stay on blank launch");
  assert.equal(desk.includes("ExampleArt"), false, "starter chips must not preload example artwork");
  const pane = story("StudioConversationPane.tsx");
  assert.ok(pane.includes("chat-form"));
  assert.ok(pane.includes("CurrentAccountBadge"));
  assert.ok(pane.includes("data-model-indicator"));
});

test("U01-01 new studio files stay token-only and within the LOC budget", () => {
  const files = [
    "story/StudioConversationPane.tsx",
    "story/StudioSplitter.tsx",
    "story/StudioAvatarMenu.tsx",
    "story/StudioModeBar.tsx",
    "story/StudioSettingsDialog.tsx",
    "story/studio-store.ts",
    "story/mode-shortcuts.ts",
    "panes/SourcesPane.tsx",
  ];
  for (const rel of files) {
    assert.equal(exists(rel), true, `missing ${rel}`);
    const text = source(rel);
    assert.equal(RAW_COLOR.test(text), false, `${rel} contains a raw color`);
    assert.equal(ORANGE.test(text), false, `${rel} contains banned orange`);
    assert.ok(text.split("\n").length <= 400, `${rel} exceeds 400 LOC`);
  }
  const desk = story("StoryDesk.tsx");
  assert.ok(desk.split("\n").length <= 350, "StoryDesk.tsx should be split below 350 LOC");
});
