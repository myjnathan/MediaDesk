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

