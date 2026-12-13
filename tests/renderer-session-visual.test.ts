import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  SESSION_STATE_TEXT,
  llmPreset,
  sessionNeedsHuman,
  sessionStateText,
} from "../apps/desktop/src/renderer-react/domain/labels.ts";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const SHELL_DIR = path.join(REPO_ROOT, "apps/desktop/src/renderer-react");

function readShell(relative: string): string {
  return fs.readFileSync(path.join(SHELL_DIR, relative), "utf8");
}

const COLOR_LITERAL = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;
const BANNED_ORANGE = /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b/i;

test("session state labels cover the eight states and flag human action", () => {
  assert.deepEqual(SESSION_STATE_TEXT, {
    idle: "未登录",
    opening: "打开中",
    awaiting_user: "等待扫码",
    human_action_required: "需要人工验证",
    authenticated: "已登录",
    expired: "已过期",
    closed: "已关闭",
    error: "出错",
  });
  assert.equal(sessionStateText({ state: "human_action_required" }), "需要人工验证");
  assert.equal(sessionStateText(null), "未登录");
  assert.equal(sessionStateText({ state: "mystery" }), "未知");
  assert.equal(sessionNeedsHuman({ state: "human_action_required" }), true);
  assert.equal(sessionNeedsHuman({ state: "authenticated" }), false);
  assert.equal(sessionNeedsHuman(null), false);
});

test("llmPreset returns exact BYOK endpoints for the three presets", () => {
  assert.deepEqual(llmPreset("deepseek"), {
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
  });
  assert.deepEqual(llmPreset("openai"), {
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
  });
  assert.deepEqual(llmPreset("ollama"), {
    baseUrl: "http://127.0.0.1:11434/v1",
    model: "qwen2.5",
    apiKey: "ollama",
  });
  assert.equal(llmPreset("unknown"), null);
  assert.equal(llmPreset(""), null);
});

test("PlatformGrid and SessionGrid expose login and human-verification controls", () => {
  const grid = readShell("components/accounts/PlatformGrid.tsx");
  for (const id of ["platform-grid", "session-grid", "session-alert"]) {
    assert.ok(grid.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.match(grid, /role="alert"/);
  assert.match(grid, /hidden=\{!needsHuman\}/);
  assert.ok(grid.includes("人工验证"));
  assert.ok(grid.includes("data-platform={platform.id}"));
  assert.ok(grid.includes("startSession(platform.id)"));
  assert.ok(grid.includes('"打开登录"'));
  assert.ok(grid.includes('"重新登录"'));
  assert.ok(grid.includes("openXComposer"));
});

test("accounts store starts real sessions and only polls while accounts is active", () => {
  const store = readShell("stores/accounts-store.ts");
  assert.ok(store.includes('"platforms:session-start"'));
  assert.ok(store.includes('"platforms:session-status"'));
  assert.ok(store.includes("startSessionPolling"));
  assert.ok(store.includes("stopSessionPolling"));
  assert.ok(store.includes("createPoller"));
  assert.ok(
    !/state:\s*["']idle["']/.test(store),
    "status errors must surface instead of being replaced with idle",
  );

  const app = readShell("App.tsx");
  assert.match(app, /activeTab === "accounts"/);
  assert.ok(app.includes("startSessionPolling"));
  assert.ok(app.includes("stopSessionPolling"));
  assert.ok(app.includes("beforeunload"));
});

test("renderer detects the platform and wires Cmd+1..4 and Cmd+S shortcuts", () => {
  const main = readShell("main.tsx");
  assert.ok(main.includes("document.body.dataset.platform"));
  assert.ok(main.includes("navigator.platform"));
  assert.ok(main.includes("navigator.userAgent"));
  assert.ok(main.includes("darwin"));

  const shortcuts = readShell("use-tab-shortcuts.ts");
  for (const needle of ["metaKey", "ctrlKey", "altKey", "keydown", "preventDefault"]) {
    assert.ok(shortcuts.includes(needle), `use-tab-shortcuts missing ${needle}`);
  }
  assert.ok(shortcuts.includes('"1"'));
  assert.ok(shortcuts.includes('"4"'));

  const workshop = readShell("panes/WorkshopPane.tsx");
  assert.match(workshop, /event\.key\.toLowerCase\(\) !== "s"/);
  assert.match(workshop, /event\.metaKey \|\| event\.ctrlKey/);
  assert.ok(workshop.includes("selectedDraftId"));
  assert.ok(workshop.includes('submitEditorAction("save")'));
});

test("LlmSection exposes CC Switch multi-provider hub, presets, speedtest, model fetch and test controls", () => {
  const hub = [
    readShell("components/accounts/LlmSection.tsx"),
    readShell("components/accounts/ProviderEditorForm.tsx"),
    readShell("components/accounts/ProviderPresetPicker.tsx"),
    readShell("components/accounts/EndpointSpeedTestPanel.tsx"),
    readShell("components/accounts/ProviderImportPanel.tsx"),
    readShell("components/accounts/ProviderCardList.tsx"),
  ].join("\n");
  for (const id of [
    "llm-switcher-hub",
    "btn-llm-new-provider",
    "btn-llm-open-import",
    "llm-form",
    "llm-provider-name",
    "llm-api-format",
    "llm-api-key",
    "llm-model",
    "llm-base-url",
    "llm-temperature",
    "btn-llm-test",
    "btn-llm-fetch-models",
    "btn-llm-speedtest-run",
    "llm-test-status",
  ]) {
    assert.ok(hub.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.ok(hub.includes("id={`llm-preset-${preset.id}`}"), "preset buttons must render dynamic preset IDs");
  assert.ok(hub.includes("测试连接"), "missing 测试连接 button");
  assert.ok(hub.includes("password"), "API key input must default to masked password mode");
});

test("accounts store creates local drafts, tests the LLM and opens the X composer", () => {
  const store = readShell("stores/accounts-store.ts");
  assert.ok(store.includes("llmPreset"));
  assert.ok(store.includes('"llm:test-connection"'));
  assert.ok(store.includes('"x:open-composer"'));
  assert.ok(store.includes("applyLlmPreset"));
  assert.ok(store.includes("saveLlmConfig"));
  assert.ok(store.includes("testLlmConnection"));

  const workshop = readShell("stores/workshop-store.ts");
  assert.ok(workshop.includes('"drafts:create"'));
  assert.ok(workshop.includes("btn-new-draft") || workshop.includes("draft-status-line"));
  assert.ok(!store.includes('"platforms:qr-login"'), "login must not use static qr-login");
});

test("panes.css styles accounts, session and BYOK surfaces with design tokens", () => {
  const css = readShell("styles/panes.css");
  for (const selector of [
    ".session-alert",
    ".session-grid",
    ".session-card",
    ".session-state",
    ".platform-actions",
    ".llm-preset-row",
    "[hidden]",
  ]) {
    assert.ok(css.includes(selector), `panes.css missing ${selector}`);
  }
  assert.ok(css.includes("var(--status-danger)"));
  assert.doesNotMatch(css, COLOR_LITERAL);
  assert.doesNotMatch(css, /\b(?:rgba?|hsla?)\s*\(/i);
  assert.doesNotMatch(css, BANNED_ORANGE);
});

test("shell styles wire glass, ambient sky, bento and disclosures with design tokens", () => {
  const css = `${readShell("styles/shell.css")}\n${readShell("styles/panes.css")}`;
  for (const needle of [
    "backdrop-filter",
    "var(--bg-ambient-sky)",
    ".bento-grid",
    ".bento-card",
    ".settings-disclosure",
    ".workbench-grid",
    "var(--traffic-light-gutter)",
  ]) {
    assert.ok(css.includes(needle), `shell styles missing ${needle}`);
  }
  assert.match(css, /border-radius:\s*var\(--radius-pill\)/);
  assert.match(css, /body\[data-platform="darwin"\]/);
  assert.ok(!COLOR_LITERAL.test(css), "shell styles contain a raw hex color");
  assert.ok(!/\b(?:rgba?|hsla?)\s*\(/i.test(css), "shell styles contain a functional color");
  assert.doesNotMatch(css, BANNED_ORANGE);
});
