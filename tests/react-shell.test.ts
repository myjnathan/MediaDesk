import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SHELL_DIR = path.join(ROOT, "apps/desktop/src/renderer-react");

function read(relative: string): string {
  return fs.readFileSync(path.join(SHELL_DIR, relative), "utf8");
}

test("electron-vite config builds main, preload and renderer into dist/electron-vite", () => {
  const config = fs.readFileSync(path.join(ROOT, "electron.vite.config.ts"), "utf8");
  for (const entry of ["main", "preload", "renderer"]) {
    assert.match(config, new RegExp(`\\b${entry}:\\s*\\{`), `missing ${entry} config`);
  }
  assert.ok(config.includes("apps/desktop/src/main/react-main.ts"));
  assert.ok(config.includes("apps/desktop/src/preload/index.ts"));
  assert.ok(config.includes("apps/desktop/src/renderer-react/index.html"));
  assert.ok(config.includes("dist/electron-vite/main"));
  assert.ok(config.includes("dist/electron-vite/preload"));
  assert.ok(config.includes("dist/electron-vite/renderer"));
  assert.match(config, /format:\s*"es"/);
  assert.match(config, /format:\s*"cjs"/);
  assert.ok(config.includes("@vitejs/plugin-react"));
});

test("package build runs scripts/build-desktop.mjs and electron-vite side by side", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as {
    main: string;
    scripts: Record<string, string>;
  };
  assert.match(pkg.scripts.build!, /scripts\/build-desktop\.mjs/);
  assert.match(pkg.scripts.build!, /electron-vite build/);
  assert.equal(pkg.scripts["build:electron-vite"], "electron-vite build");
  assert.equal(pkg.main, "dist/electron-vite/main/index.mjs");
  const smoke = fs.readFileSync(path.join(ROOT, "scripts/smoke-e2e.sh"), "utf8");
  assert.ok(smoke.includes("scripts/smoke-react-e2e.mjs"));
  assert.ok(!smoke.includes("scripts/smoke-e2e.mjs"));
});

test("React shell wires Zustand state, four Lucide tabs and Cmd+1..4 shortcuts", () => {
  const state = read("app-state.ts");
  assert.match(state, /from\s+["']zustand["']/);
  assert.match(state, /create<ShellState>/);
  assert.match(state, /activeTab/);

  const tabConfig = read("tab-config.ts");
  const order = [...tabConfig.matchAll(/id:\s*"([a-z]+)"/g)].map((match) => match[1]);
  assert.deepEqual(order, ["today", "workshop", "schedule", "accounts"]);
  for (const icon of ["Sun", "PenLine", "CalendarDays", "Users"]) {
    assert.ok(tabConfig.includes(icon), `missing Lucide icon ${icon}`);
  }

  const tabBar = read("components/TabBar.tsx");
  assert.ok(tabBar.includes('role="tablist"'));
  assert.ok(tabBar.includes('role="tab"'));
  assert.ok(tabBar.includes("aria-selected"));
  assert.ok(tabBar.includes("panel-"));
  assert.ok(tabBar.includes("liquid-glass-tab"));
  assert.doesNotMatch(tabBar, /\b(?:innerHTML|dangerouslySetInnerHTML)\b/);

  const shortcuts = read("use-tab-shortcuts.ts");
  assert.match(shortcuts, /metaKey/);
  assert.match(shortcuts, /ctrlKey/);
  assert.ok(shortcuts.includes('"1"'));
  assert.ok(shortcuts.includes('"4"'));
  assert.match(shortcuts, /addEventListener\("keydown"/);
  assert.match(shortcuts, /removeEventListener\("keydown"/);
});

test("React shell consumes the single design-tokens.css source before its own styles", () => {
  const main = read("main.tsx");
  assert.match(main, /import\s+["']\.\.\/renderer\/design-tokens\.css["']/);
  assert.ok(main.includes("./styles/shell.css"));
  const tokensIndex = main.indexOf("../renderer/design-tokens.css");
  const shellIndex = main.indexOf("./styles/shell.css");
  assert.ok(tokensIndex >= 0 && shellIndex > tokensIndex, "design tokens must load before shell styles");

  const css = read("styles/shell.css");
  assert.match(css, /var\(--surface-canvas\)/);
  assert.match(css, /var\(--glass-pill-bg\)/);
  assert.match(css, /backdrop-filter:\s*blur\(/);
  assert.ok(css.includes("var(--font-sans)"));
  assert.match(css, /PingFang|font-sans/);
  assert.doesNotMatch(css, /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/);
  assert.doesNotMatch(css, /\b(?:rgba?|hsla?)\s*\(/i);
  assert.doesNotMatch(css, /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b/i);
});

test("React shell source stays free of Node imports and inline styles", () => {
  const files = [
    "App.tsx",
    "main.tsx",
    "app-state.ts",
    "tab-config.ts",
    "use-tab-shortcuts.ts",
    "components/TabBar.tsx",
    "components/Panel.tsx",
    "components/TitleBar.tsx",
  ];
  for (const file of files) {
    const source = read(file);
    assert.ok(!/from\s+["']node:/.test(source), `${file} imports a Node module`);
    assert.ok(!/\brequire\s*\(/.test(source), `${file} uses require()`);
    assert.ok(!/\bstyle\s*=/.test(source), `${file} uses an inline style attribute`);
  }
});

test("React shell entry is wired into the electron-vite main process", () => {
  const main = fs.readFileSync(path.join(ROOT, "apps/desktop/src/main/react-main.ts"), "utf8");
  assert.ok(main.includes("launchDesktopApp"));
  assert.ok(main.includes("../renderer/index.html"));
  assert.doesNotMatch(main, /\bstyle\s*=/);
});
