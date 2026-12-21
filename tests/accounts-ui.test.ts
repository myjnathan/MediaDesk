import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { useCreatorAccountStore } from "../apps/desktop/src/renderer-react/stores/creator-account-store.ts";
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

function clearMockBridge(): void {
  delete (globalThis as { window?: unknown }).window;
  useCreatorAccountStore.setState({ account: null, loading: false, error: null });
}

test("creator-account store loads, creates and switches accounts through creator:accounts", async () => {
  const calls: Array<{ channel: string; payload: unknown }> = [];
  let next: CreatorAccountState = DEFAULT_STATE;
  installMockBridge(async (channel, payload) => {
    calls.push({ channel, payload });
    return { ok: true, data: next };
  });
  try {
    await useCreatorAccountStore.getState().load();
    assert.equal(useCreatorAccountStore.getState().account?.currentName, "默认账号");
    assert.deepEqual(calls[0], { channel: "creator:accounts", payload: { op: "state" } });

    next = {
      currentId: "acct_photo",
      currentName: "摄影号",
      accounts: [
        { id: null, name: "默认账号", builtin: true },
        { id: "acct_photo", name: "摄影号", builtin: false },
      ],
    };
    assert.equal(await useCreatorAccountStore.getState().create("摄影号"), true);
    assert.deepEqual(calls[1], { channel: "creator:accounts", payload: { op: "create", name: "摄影号" } });
    assert.equal(useCreatorAccountStore.getState().account?.currentName, "摄影号");

    next = DEFAULT_STATE;
    assert.equal(await useCreatorAccountStore.getState().select(null), true);
    assert.deepEqual(calls[2], { channel: "creator:accounts", payload: { op: "select", id: null } });
    assert.equal(useCreatorAccountStore.getState().account?.currentId, null);
    assert.equal(useCreatorAccountStore.getState().error, null);

    installMockBridge(async () => ({ ok: false, error: { code: "INVALID_PAYLOAD", message: "同名账号已存在" } }));
    assert.equal(await useCreatorAccountStore.getState().create("摄影号"), false);
    assert.match(useCreatorAccountStore.getState().error ?? "", /同名账号已存在/);
  } finally {
    clearMockBridge();
  }
});

test("settings exposes creator account confirmation and isolated legacy migration entries", () => {
  const pane = source("panes/AccountsPane.tsx");
  for (const label of ["平台账号", "API 与密钥", "创作账号", "旧库迁移"]) {
    assert.ok(pane.includes(label), `AccountsPane missing ${label}`);
  }
  assert.ok(pane.includes("CreatorAccountPanel"));
  assert.ok(pane.includes("LibraryMigrationPanel"));
  assert.ok(pane.includes("data-current-account"));
  assert.ok(pane.includes("当前创作账号"));

  const accountPanel = source("components/accounts/CreatorAccountPanel.tsx");
  assert.ok(accountPanel.includes("useCreatorAccountStore"));
  assert.ok(accountPanel.includes("当前创作账号"));
  assert.ok(accountPanel.includes("新建并切换"));
  assert.ok(accountPanel.includes("aria-pressed"));
  assert.ok(accountPanel.includes("data-account-id"));
  assert.ok(accountPanel.includes("互不串用"));

  const migration = source("components/accounts/LibraryMigrationPanel.tsx");
  assert.ok(migration.includes("library:migrate"));
  assert.ok(migration.includes("旧库副本迁移"));
  assert.ok(migration.includes("data-migration-status"));
  assert.ok(migration.includes("data-migration-summary"));
  for (const label of ["作品", "版本", "附件", "失败项", "核对报告"]) {
    assert.ok(migration.includes(label), `LibraryMigrationPanel missing ${label}`);
  }
  assert.ok(migration.includes("旧库未被修改") || migration.includes("不改写源文件"));

  const extensions = source("components/extensions/ExtensionCenter.tsx");
  assert.ok(extensions.includes("accountName"));
  assert.ok(extensions.includes("useCreatorAccountStore"));
  const memory = source("components/extensions/ExtensionMemoryTab.tsx");
  assert.ok(memory.includes("accountName"));
  assert.ok(memory.includes("当前账号"));
  assert.ok(memory.includes("data-memory-account"));
  assert.ok(memory.includes("编辑"));
  assert.ok(memory.includes("删除全部版本"));
});

test("creation page always shows the current account and links to settings", () => {
  const desk = source("story/StudioConversationPane.tsx");
  assert.ok(desk.includes("<CurrentAccountBadge"));
  const badge = source("components/CurrentAccountBadge.tsx");
  assert.ok(badge.includes("useCreatorAccountStore"));
  assert.ok(badge.includes("data-current-account"));
  assert.ok(badge.includes("当前账号"));
  assert.ok(badge.includes('openAccountsSection("creator")'));
  assert.ok(badge.includes("load"));
});

test("new account and migration UI files stay token-only and within the LOC budget", () => {
  const files = [
    "panes/AccountsPane.tsx",
    "components/accounts/CreatorAccountPanel.tsx",
    "components/accounts/LibraryMigrationPanel.tsx",
    "components/CurrentAccountBadge.tsx",
    "stores/creator-account-store.ts",
    "components/extensions/ExtensionCenter.tsx",
    "components/extensions/ExtensionMemoryTab.tsx",
    "story/StoryDesk.tsx",
    "story/studio.css",
    "story/story.css",
  ];
  for (const file of files) {
    const text = source(file);
    assert.equal(RAW_COLOR.test(text), false, `${file} contains a raw color`);
    assert.equal(/\bstyle=\{\{/.test(text), false, `${file} uses inline styles`);
    if (!file.endsWith(".css")) {
      assert.ok(text.split("\n").length <= 400, `${file} exceeds 400 LOC`);
    }
  }
});
