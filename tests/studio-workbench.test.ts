import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { useAppStore } from "../apps/desktop/src/renderer-react/state/app-store.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const RENDERER = path.join(ROOT, "apps/desktop/src/renderer-react");
const RAW_COLOR = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b|\b(?:rgba?|hsla?)\s*\(/i;
const ORANGE = /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b/i;

function source(relative: string): string {
  return fs.readFileSync(path.join(RENDERER, relative), "utf8");
}

test("U01-01 top navigation exposes four areas: 创作/资料/作品/任务", () => {
  const shell = source("ui/AppShell.tsx");
  const areas = [...shell.matchAll(/\{ id: "(home|sources|works|tasks)", label: "([^"]+)", Icon:/g)];
  assert.deepEqual(areas.map((match) => match[1]), ["home", "sources", "works", "tasks"]);
  assert.deepEqual(areas.map((match) => match[2]), ["创作", "资料", "作品", "任务"]);
  assert.ok(shell.includes('aria-label="主导航"'));
});

test("U01-01 left conversation pane stays mounted across areas and drawers", () => {
  const shell = source("ui/AppShell.tsx");
  assert.match(shell, /<ConversationPane\s*\/>/);
  assert.match(shell, /<aside className="md-aside">/);
  assert.match(shell, /role="separator"/);
  assert.match(shell, /aria-orientation="vertical"/);
  assert.match(shell, /setConversationWidth/);
  const conversation = source("ui/ConversationPane.tsx");
  assert.match(conversation, /aria-label="对话输入"/);
  assert.match(conversation, /aria-label="全局搜索"/);
  assert.match(conversation, /aria-label="新对话"/);
  assert.match(conversation, /setDrawer\("finder"\)/);
  assert.match(conversation, /startNewChat/);
});

test("U01-01 avatar drawer, settings drawer and three-mode switcher exist", () => {
  const avatar = source("ui/drawers/AvatarDrawer.tsx");
  for (const label of ["个人信息", "它了解的我", "待我处理", "管理身份"]) {
    assert.ok(avatar.includes(label), `AvatarDrawer missing ${label}`);
  }
  assert.ok(avatar.includes("creator:tools"), "avatar memory must use creator:tools");
  assert.ok(avatar.includes("switchCreatorAccount"), "identity switch must reset app state");

  const shell = source("ui/AppShell.tsx");
  for (const label of ["创作", "专注编辑", "发布前预览"]) {
    assert.ok(shell.includes(label), `AppShell mode switch missing ${label}`);
  }
  assert.ok(shell.includes('aria-label="视图模式"'));
  assert.ok(shell.includes('setDrawer("avatar")'));
  assert.ok(shell.includes('setDrawer("settings")'));
  assert.ok(shell.includes('setDrawer("finder")'));
});

test("U01-01 settings, account and migration entry drawers exist", () => {
  const settings = source("ui/drawers/SettingsDrawer.tsx");
  for (const label of ["模型 API 接入", "自媒体平台账号与登录", "工具中心（Skills / MCP）", "外观", "资料迁移"]) {
    assert.ok(settings.includes(label), `SettingsDrawer missing ${label}`);
  }
  assert.ok(settings.includes("drawer-row"));
  assert.ok(source("ui/drawers/AccountsDrawer.tsx").includes("account:session"));
  assert.ok(source("ui/drawers/MigrationDrawer.tsx").includes("library:migrate"));
  const sources = source("ui/SourcesWorkspace.tsx");
  assert.ok(sources.includes("useLibrary"));
  assert.ok(source("ui/sources/library-api.ts").includes("creator:library"));
});

test("U01-01 app store keeps modes, splitter bounds and area state", () => {
  const initial = {
    area: useAppStore.getState().area,
    mode: useAppStore.getState().mode,
    conversationWidth: useAppStore.getState().conversationWidth,
  };
  try {
    const store = useAppStore;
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
    store.getState().setArea("sources");
    assert.equal(store.getState().area, "sources");
    store.getState().setArea("home");
    assert.equal(store.getState().area, "home");
  } finally {
    useAppStore.setState(initial);
  }
});

test("U01-01 mode shortcuts ignore typing, dialogs and non-home areas", () => {
  const shell = source("ui/AppShell.tsx");
  assert.match(shell, /event\.key === "1"\) state\.setMode\("A"\)/);
  assert.match(shell, /event\.key === "2"\) state\.setMode\("B"\)/);
  assert.match(shell, /event\.key === "3"\) state\.setMode\("C"\)/);
  assert.match(shell, /editable/);
  assert.match(shell, /state\.drawer \|\| editable \|\| state\.area !== "home" \|\| !state\.doc/);
  assert.match(shell, /event\.key\.toLowerCase\(\) === "k"/);
  assert.match(shell, /event\.key === ","/);
});

test("U01-01 blank launch shows clean empty canvas without example artwork preload", () => {
  const workspace = source("ui/CreationWorkspace.tsx");
  assert.ok(workspace.includes("emptyWork"));
  assert.ok(workspace.includes("先从一份作品开始"));
  assert.equal(workspace.includes("ExampleArt"), false);
  assert.equal(source("ui/ConversationPane.tsx").includes("example-art"), false);
  const conversation = source("ui/ConversationPane.tsx");
  assert.ok(conversation.includes("composer-form"));
  assert.ok(conversation.includes("composer"));
  assert.ok(conversation.includes("llmLabel"));
});

test("U01-01 clean-slate shell and workspace files stay token-only and within the LOC budget", () => {
  const files = [
    "ui/AppShell.tsx",
    "ui/ConversationPane.tsx",
    "ui/CreationWorkspace.tsx",
    "ui/SourcesWorkspace.tsx",
    "ui/WorksWorkspace.tsx",
    "ui/TasksWorkspace.tsx",
    "ui/CardStage.tsx",
    "ui/TextReadingStage.tsx",
    "ui/VideoStage.tsx",
    "ui/DeliveryStage.tsx",
    "ui/WorkDetailDrawer.tsx",
    "ui/WorkspaceModals.tsx",
    "ui/Dialog.tsx",
    "state/app-store.ts",
    "state/app-types.ts",
    "state/app-actions.ts",
    "domain/works.ts",
    "domain/tasks.ts",
    "domain/platforms.ts",
    "domain/session.ts",
  ];
  for (const rel of files) {
    const text = source(rel);
    assert.equal(RAW_COLOR.test(text), false, `${rel} contains a raw color`);
    assert.equal(ORANGE.test(text), false, `${rel} contains banned orange`);
    assert.equal(/catch\s*(\([^)]*\))?\s*\{\s*\}/.test(text), false, `${rel} has an empty catch`);
    assert.ok(text.split("\n").length <= 400, `${rel} exceeds 400 LOC`);
  }
  for (const css of ["ui/shell.css", "ui/workspace.css", "ui/pages.css", "ui/archive.css"]) {
    const text = source(css);
    assert.equal(RAW_COLOR.test(text), false, `${css} contains a raw color`);
    assert.equal(ORANGE.test(text), false, `${css} contains banned orange`);
  }
});
