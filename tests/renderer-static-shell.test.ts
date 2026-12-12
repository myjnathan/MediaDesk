import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const TOKENS_DIR = path.join(REPO_ROOT, "apps/desktop/src/renderer");
const SHELL_DIR = path.join(REPO_ROOT, "apps/desktop/src/renderer-react");

function readTokens(file: string): string {
  return fs.readFileSync(path.join(TOKENS_DIR, file), "utf8");
}

function readShell(relative: string): string {
  return fs.readFileSync(path.join(SHELL_DIR, relative), "utf8");
}

function collectFiles(dir: string, pattern: RegExp): string[] {
  const found: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...collectFiles(full, pattern));
    else if (pattern.test(entry.name)) found.push(full);
  }
  return found;
}

const SHELL_SOURCES = collectFiles(SHELL_DIR, /\.(ts|tsx|html|css)$/);
const SHELL_TEXT = SHELL_SOURCES.map((file) => fs.readFileSync(file, "utf8")).join("\n");

const COLOR_LITERAL = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;
const BANNED_ORANGE = /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b/i;

test("design tokens expose Apple blue and a six-step graphite scale with no orange", () => {
  const css = readTokens("design-tokens.css");
  assert.match(css, /--brand-blue\s*:\s*#0095ff/i);
  assert.match(css, /--brand-blue-strong\s*:\s*#007aff/i);
  for (const level of ["900", "700", "500", "300", "100", "50"]) {
    assert.match(css, new RegExp(`--graphite-${level}\\s*:`), `missing --graphite-${level}`);
  }
  assert.match(css, /color-scheme\s*:\s*light/);
  assert.doesNotMatch(css, BANNED_ORANGE);
});

test("design tokens define three studio themes and every studio token", () => {
  const css = readTokens("design-tokens.css");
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
  assert.doesNotMatch(css, BANNED_ORANGE);
});

test("design tokens expose the Today mist-silver ambient gradient and opal glass tokens", () => {
  const css = readTokens("design-tokens.css");
  const sky = /--bg-ambient-sky\s*:\s*([^;]+);/i.exec(css);
  assert.ok(sky, "missing --bg-ambient-sky");
  const a = sky![1]!.indexOf("#e0e1e8");
  const b = sky![1]!.indexOf("#d8dae1");
  const c = sky![1]!.indexOf("#dddee3");
  assert.ok(a >= 0 && b > a && c > b, "mist-silver ambient stops must appear in order");
  for (const token of [
    "--primary-ink",
    "--glass-pill-bg",
    "--glass-pill-border",
    "--glass-pill-active",
    "--glass-pill-active-fg",
    "--glass-pill-active-shadow",
    "--glass-card-bg",
    "--glass-card-border",
    "--glass-elevated-bg",
    "--glass-inset-shadow",
    "--traffic-light-gutter",
  ]) {
    assert.match(css, new RegExp(`${token}\\s*:`), `missing ${token}`);
  }
  assert.doesNotMatch(css, BANNED_ORANGE);
});

test("React renderer sources contain no raw color literals", () => {
  assert.ok(SHELL_SOURCES.length > 10, "expected the React renderer source tree");
  for (const file of SHELL_SOURCES) {
    const source = fs.readFileSync(file, "utf8");
    const relative = path.relative(SHELL_DIR, file);
    assert.ok(!COLOR_LITERAL.test(source), `${relative} contains a raw hex color`);
    assert.ok(!/\b(?:rgba?|hsla?)\s*\(/i.test(source), `${relative} contains a functional color`);
  }
  assert.ok(SHELL_TEXT.includes("var(--brand-blue"));
  assert.doesNotMatch(SHELL_TEXT, BANNED_ORANGE);
});

test("renderer-react/index.html keeps a strict CSP and local module entry", () => {
  const html = readShell("index.html");
  assert.ok(html.includes("default-src 'self'"));
  assert.ok(html.includes("script-src 'self'"));
  assert.ok(html.includes("connect-src 'none'"));
  assert.ok(html.includes("object-src 'none'"));
  assert.ok(html.includes('id="root"'));
  assert.ok(/<script\b[^>]*type="module"[^>]*src="\/main\.tsx"/.test(html));
  assert.ok(!/<script\b(?![^>]*\bsrc\s*=)[^>]*>/i.test(html), "no inline <script> blocks allowed");
  assert.ok(!/\bstyle\s*=/i.test(html), "no inline style attributes allowed");
  assert.ok(!/https?:\/\//i.test(html), "no remote URLs allowed");
});

test("React panes expose the full Workbench, Accounts and Today control surface", () => {
  for (const id of [
    "today-date",
    "today-quota",
    "today-snapshot-count",
    "billing-status",
    "briefing-output",
    "btn-briefing",
    "subagent-count",
    "btn-subagent-toggle",
    "subagent-list",
    "style-capsule",
    "style-editor",
    "style-input",
    "style-count",
    "btn-style-save",
    "style-status",
    "chat-context",
    "chat-log",
    "chat-form",
    "chat-input",
    "btn-chat-send",
    "chat-diff",
    "btn-apply-diff",
    "btn-discard-diff",
    "editor-context",
    "draft-title",
    "draft-editor",
    "btn-editor-save",
    "btn-editor-undo",
    "btn-editor-redo",
    "btn-editor-close",
    "editor-status",
    "draft-list",
    "btn-new-draft",
    "draft-status-line",
    "mcp-import-form",
    "mcp-server-select",
    "mcp-document-id",
    "mcp-title",
    "btn-mcp-import",
    "mcp-status",
    "mcp-drawer",
    "btn-open-mcp-workshop",
    "mcp-json-input",
    "btn-mcp-import-json",
    "mcp-preset-list",
    "mcp-preset-form",
    "mcp-server-list",
    "mcp-tool-list",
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
    "platform-grid",
    "btn-sync-all",
    "status-line",
    "btn-open-mcp-accounts",
    "session-alert",
    "session-grid",
    "license-form",
    "license-message",
    "llm-form",
    "llm-preset-deepseek",
    "llm-preset-openai",
    "llm-preset-ollama",
    "btn-llm-test",
    "llm-test-status",
    "api-key-create",
    "api-key-list",
    "api-key-once",
    "workspace",
    "root",
  ]) {
    assert.ok(SHELL_TEXT.includes(`id="${id}"`) || SHELL_TEXT.includes(`id={\`${id}`), `missing #${id}`);
  }
  assert.ok(SHELL_TEXT.includes("推入草稿箱"));
  assert.ok(!SHELL_TEXT.includes('id="btn-publish"'), "no publish button allowed");
  assert.ok(!SHELL_TEXT.includes("studio:publish"), "no publish channel allowed");
});

test("React shell keeps tabs, Chat, settings and Craft Floor conventions", () => {
  const tabConfig = readShell("tab-config.ts");
  for (const id of ['"today"', '"workshop"', '"schedule"', '"accounts"']) {
    assert.ok(tabConfig.includes(id), `missing tab ${id}`);
  }
  for (const label of ["今日", "工坊", "排期", "账号"]) {
    assert.ok(tabConfig.includes(label), `missing tab label ${label}`);
  }
  const tabBar = readShell("components/TabBar.tsx");
  assert.ok(tabBar.includes('id="workspace-tabs"'));
  assert.ok(tabBar.includes("liquid-glass-tab"));
  assert.ok(tabBar.includes("aria-selected"));
  assert.ok(tabBar.includes("panel-"));

  const chatPanel = readShell("components/workshop/ChatPanel.tsx");
  assert.ok(chatPanel.includes("chat-message"));
  assert.ok(chatPanel.includes("data-hunk-id"));
  assert.ok(chatPanel.includes("hunk-${hunk.id}-accept"));
  assert.ok(chatPanel.includes("hunk-${hunk.id}-reject"));
  assert.ok(chatPanel.includes('data-tone={message.tone}'));
  assert.ok(readShell("components/accounts/LlmSection.tsx").includes("settings-disclosure"));
  assert.ok(readShell("components/accounts/LicenseSection.tsx").includes("settings-disclosure"));
  assert.ok(readShell("panes/AccountsPane.tsx").includes("accounts-pane"));
});

test("React renderer avoids Node imports, banned DOM APIs and inline styles", () => {
  for (const file of SHELL_SOURCES) {
    const source = fs.readFileSync(file, "utf8");
    const relative = path.relative(SHELL_DIR, file);
    assert.ok(!/from\s+["']node:/.test(source), `${relative} imports a Node module`);
    assert.ok(!/\brequire\s*\(/.test(source), `${relative} uses require()`);
    for (const banned of [
      "innerHTML",
      "dangerouslySetInnerHTML",
      "outerHTML",
      "insertAdjacentHTML",
      "eval(",
      "new Function",
      "document.write",
    ]) {
      assert.ok(!source.includes(banned), `${relative} uses banned DOM API ${banned}`);
    }
    assert.ok(!/\bstyle=\{\{/.test(source), `${relative} uses an inline style attribute`);
    assert.ok(!/[A-Za-z]:\\\\/.test(source), `${relative} contains a Windows absolute path`);
    assert.ok(!/\/Users\//.test(source), `${relative} contains a macOS absolute path`);
    assert.ok(!/~\//.test(source), `${relative} contains a home shorthand`);
  }
});

test("React shell clears polling on unload and dedupes chat by session identity", () => {
  assert.ok(readShell("App.tsx").includes("beforeunload"));
  assert.ok(readShell("App.tsx").includes("stopSessionPolling"));
  assert.ok(readShell("stores/workspace-store.ts").includes("replyIdentity"));
  assert.ok(readShell("stores/workspace-store.ts").includes("createPoller"));
});

test("legacy renderer, loc-baseline and legacy E2E wiring are gone", () => {
  for (const legacy of [
    "apps/desktop/src/renderer/app.mjs",
    "apps/desktop/src/renderer/ui-state.mjs",
    "apps/desktop/src/renderer/index.html",
    "apps/desktop/src/renderer/styles.css",
    ".ai/loc-baseline.json",
    "scripts/smoke-e2e.mjs",
    "tests/helpers/renderer-ui-harness.ts",
  ]) {
    assert.equal(fs.existsSync(path.join(REPO_ROOT, legacy)), false, `${legacy} must be deleted`);
  }
  assert.equal(fs.existsSync(path.join(TOKENS_DIR, "design-tokens.css")), true);
});

test("build config targets electron-vite and packages only", () => {
  const build = fs.readFileSync(path.join(REPO_ROOT, "scripts/build-desktop.mjs"), "utf8");
  assert.ok(build.includes("packages/server/src/index.ts"));
  assert.ok(build.includes("packages/dsh-plugin/src/index.ts"));
  assert.ok(!build.includes("apps/desktop/src/renderer/app.mjs"));
  assert.ok(!build.includes("ui-state.mjs"));
  assert.ok(!build.includes("renderer/app.mjs"));

  const config = fs.readFileSync(path.join(REPO_ROOT, "electron.vite.config.ts"), "utf8");
  assert.ok(config.includes("./apps/desktop/src/renderer-react/index.html"));
  assert.ok(config.includes("./apps/desktop/src/main/react-main.ts"));
  assert.ok(config.includes("./apps/desktop/src/preload/index.ts"));

  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8")) as {
    main: string;
  };
  assert.equal(pkg.main, "dist/electron-vite/main/index.mjs");

  const builder = fs.readFileSync(path.join(REPO_ROOT, "electron-builder.yml"), "utf8");
  assert.ok(builder.includes("dist/electron-vite/**/*"));
  assert.ok(builder.includes("dist/packages/**/*"));

  const smoke = fs.readFileSync(path.join(REPO_ROOT, "scripts/smoke-e2e.sh"), "utf8");
  assert.ok(smoke.includes("dist/electron-vite/main/index.mjs"));
  assert.ok(smoke.includes("scripts/smoke-react-e2e.mjs"));
  assert.ok(!smoke.includes("scripts/smoke-e2e.mjs"));
});

test("packages/core/src/studio contains no raw color literals", () => {
  const studioDir = path.join(REPO_ROOT, "packages/core/src/studio");
  for (const file of fs.readdirSync(studioDir).filter((name) => name.endsWith(".ts"))) {
    const source = fs.readFileSync(path.join(studioDir, file), "utf8");
    assert.ok(!COLOR_LITERAL.test(source), `${file} contains a raw hex color`);
    assert.ok(!/\b(?:rgba?|hsla?)\s*\(/i.test(source), `${file} contains a functional color`);
  }
});
