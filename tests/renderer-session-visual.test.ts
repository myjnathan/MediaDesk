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
import { loadUiState, makeFakeDocument } from "./helpers/renderer-ui-harness.ts";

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
