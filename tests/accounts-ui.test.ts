import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { switchCreatorAccount } from "../apps/desktop/src/renderer-react/state/app-actions.ts";
import { useAppStore } from "../apps/desktop/src/renderer-react/state/app-store.ts";
import type { CreatorAccountState } from "../apps/desktop/src/shared/creator-account.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const RENDERER = path.join(ROOT, "apps/desktop/src/renderer-react");
const RAW_COLOR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/i;

function source(relative: string): string {
  return fs.readFileSync(path.join(RENDERER, relative), "utf8");
}

const DEFAULT_STATE: CreatorAccountState = {
  currentId: null,
  currentName: "默认账号",
  accounts: [{ id: null, name: "默认账号", builtin: true }],
};

function installMockBridge(handler: (channel: string, payload: unknown) => Promise<unknown>): void {
  (globalThis as { window?: unknown }).window = { creatorhub: { invoke: handler } };
}

function resetAppStore(): void {
  useAppStore.setState({
    area: "home",
    mode: "A",
    viewTab: "xhs",
    cardIndex: 0,
    drawer: null,
    activeWorkId: null,
    doc: null,
    chatMessages: [],
    attachedRefs: [],
    account: null,
    busy: false,
    statusText: "",
    toast: "",
    error: "",
  });
}

function clearMockBridge(): void {
  delete (globalThis as { window?: unknown }).window;
  resetAppStore();
}

test("app store loads, creates and switches accounts through creator:accounts", async () => {
  const calls: Array<{ channel: string; payload: unknown }> = [];
  let next: CreatorAccountState = DEFAULT_STATE;
  installMockBridge(async (channel, payload) => {
    calls.push({ channel, payload });
    if (channel === "studio:works" && (payload as { op?: string }).op === "bilingual-list") {
      return { ok: true, data: [] };
    }
    return { ok: true, data: next };
  });
  try {
    await useAppStore.getState().refreshAccount();
    assert.equal(useAppStore.getState().account?.currentName, "默认账号");
    assert.deepEqual(calls[0], { channel: "creator:accounts", payload: { op: "state" } });

    useAppStore.setState({
      doc: null,
      chatMessages: [{ id: "m1", role: "user", text: "旧身份输入" }],
      attachedRefs: [{ id: "r1", label: "湖面.txt", text: "薄雾", source: "授权文件夹《素材库》" }],
      cardIndex: 2,
      viewTab: "x",
      mode: "B",
      activeWorkId: "bilingual:old",
    });
    next = {
      currentId: "acct_photo",
      currentName: "摄影号",
      accounts: [
        { id: null, name: "默认账号", builtin: true },
        { id: "acct_photo", name: "摄影号", builtin: false },
      ],
    };
    const created = await switchCreatorAccount({ op: "create", name: "摄影号" });
    assert.deepEqual(calls[1], { channel: "creator:accounts", payload: { op: "create", name: "摄影号" } });
    assert.equal(calls[2]?.channel, "studio:works");
    assert.deepEqual(calls[2]?.payload, { op: "bilingual-list" });
    assert.equal(created.currentName, "摄影号");
    const state = useAppStore.getState();
    assert.equal(state.account?.currentName, "摄影号");
    assert.equal(state.doc, null);
    assert.deepEqual(state.chatMessages, []);
    assert.deepEqual(state.attachedRefs, []);
    assert.equal(state.viewTab, "xhs");
    assert.equal(state.mode, "A");
    assert.equal(state.cardIndex, 0);
    assert.equal(state.activeWorkId, null);
    assert.equal(state.error, "");

    next = DEFAULT_STATE;
    const selected = await switchCreatorAccount({ op: "select", id: null });
    assert.deepEqual(calls[3], { channel: "creator:accounts", payload: { op: "select", id: null } });
    assert.equal(selected.currentId, null);
    assert.equal(useAppStore.getState().account?.currentId, null);
    assert.equal(useAppStore.getState().error, "");

    installMockBridge(async (channel, payload) => {
      calls.push({ channel, payload });
      if (channel === "studio:works") return { ok: true, data: [] };
      return { ok: false, error: { code: "INVALID_PAYLOAD", message: "同名账号已存在" } };
    });
    await assert.rejects(
      () => switchCreatorAccount({ op: "create", name: "摄影号" }),
      /同名账号已存在/,
    );
    await useAppStore.getState().refreshAccount();
    assert.match(useAppStore.getState().error, /同名账号已存在/);
  } finally {
    clearMockBridge();
  }
});

test("clean-slate drawers expose creator identity, memory and migration entries", () => {
  const settings = source("ui/drawers/SettingsDrawer.tsx");
  for (const label of ["模型 API 接入", "自媒体平台账号与登录", "工具中心（Skills / MCP）", "资料迁移", "当前模型", "创作身份"]) {
    assert.ok(settings.includes(label), `SettingsDrawer missing ${label}`);
  }

  const accounts = source("ui/drawers/AccountsDrawer.tsx");
  for (const label of ["当前创作身份", "平台会话", "管理创作身份", "account:session"]) {
    assert.ok(accounts.includes(label), `AccountsDrawer missing ${label}`);
  }

  const avatar = source("ui/drawers/AvatarDrawer.tsx");
  for (const label of ["当前创作身份", "它了解的我", "管理身份", "新建并切换", "待我处理", "遗忘", "switchCreatorAccount", "accountKey"]) {
    assert.ok(avatar.includes(label), `AvatarDrawer missing ${label}`);
  }

  const migration = source("ui/drawers/MigrationDrawer.tsx");
  for (const label of ["library:migrate", "旧库数据目录", "data-migration-status", "作品", "版本", "附件", "失败", "旧库未被修改"]) {
    assert.ok(migration.includes(label), `MigrationDrawer missing ${label}`);
  }

  const tools = source("ui/drawers/ToolsDrawer.tsx");
  for (const label of ["工具中心（Skills / MCP）", "Skills 技能", "MCP 服务器", "creator:tools", "只读", "Computer Use 焦点检查"]) {
    assert.ok(tools.includes(label), `ToolsDrawer missing ${label}`);
  }

  const shell = source("ui/AppShell.tsx");
  assert.ok(shell.includes("account?.currentName"));
  assert.ok(shell.includes("个人信息、它了解的我与待我处理"));
  assert.ok(shell.includes('setDrawer("avatar")'));
  assert.ok(shell.includes('setDrawer("settings")'));
});

test("account and migration UI files stay token-only and within the LOC budget", () => {
  const files = [
    "ui/AppShell.tsx",
    "ui/drawers/SettingsDrawer.tsx",
    "ui/drawers/AccountsDrawer.tsx",
    "ui/drawers/AvatarDrawer.tsx",
    "ui/drawers/MigrationDrawer.tsx",
    "ui/drawers/ToolsDrawer.tsx",
    "state/app-store.ts",
    "state/app-actions.ts",
  ];
  for (const file of files) {
    const text = source(file);
    assert.equal(RAW_COLOR.test(text), false, `${file} contains a raw color`);
    assert.equal(/catch\s*(\([^)]*\))?\s*\{\s*\}/.test(text), false, `${file} has an empty catch`);
    assert.ok(text.split("\n").length <= 400, `${file} exceeds 400 LOC`);
  }
});
