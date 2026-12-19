import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const RENDERER = path.join(ROOT, "apps/desktop/src/renderer-react");
const MUSE_DIR = path.join(RENDERER, "muse");
const RAW_HEX = /#[0-9a-fA-F]{3,8}\b/;
const RAW_FN = /\b(?:rgba?|hsla?)\s*\(/;
const RAW_NUMBER_HEX = /\b0x[0-9a-fA-F]{6,8}\b/;
const EMOJI = /\p{Extended_Pictographic}/u;

function readRenderer(relative: string): string {
  return fs.readFileSync(path.join(RENDERER, relative), "utf8");
}

test("Muse renderer sources and styles stay token-only, icon-only and surface-safe", () => {
  const files = [
    ...fs
      .readdirSync(MUSE_DIR)
      .filter((name) => name.endsWith(".ts") || name.endsWith(".tsx"))
      .map((name) => path.join(MUSE_DIR, name)),
    path.join(RENDERER, "styles/muse.css"),
    path.join(RENDERER, "styles/companion-sidebar.css"),
    path.join(RENDERER, "styles/layout-redesign.css"),
  ];
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    assert.equal(RAW_HEX.test(source), false, `${path.basename(file)} uses a raw hex colour`);
    assert.equal(RAW_FN.test(source), false, `${path.basename(file)} uses a raw rgb/hsl colour`);
    assert.equal(RAW_NUMBER_HEX.test(source), false, `${path.basename(file)} uses a numeric hex colour`);
    assert.equal(source.includes(".liquid-surface"), false, `${path.basename(file)} nests a liquid surface`);
  }
});

test("one companion slot stays above chat and toolbar buttons stay in the workspace", () => {
  const today = readRenderer("panes/TodayPane.tsx");
  assert.equal(today.includes("data-muse-slot-id"), false, "Today no longer reserves a hero stage slot");
  assert.equal(today.includes("MuseScene"), false, "Today must not mount its own figurine scene");
  assert.ok(today.includes("today-bento"), "Today must use the Bento layout");
  assert.ok(today.includes("today-recent-drafts"), "Today must show recent drafts quick resume");

  for (const file of [
    "panes/WorkshopPane.tsx",
    "panes/SchedulePane.tsx",
    "panes/AccountsPane.tsx",
  ]) {
    const source = readRenderer(file);
    assert.equal(source.includes("data-muse-slot-id"), false, `${file} must not own a stage slot`);
    assert.equal(source.includes("MuseScene"), false, `${file} must not mount its own figurine scene`);
  }

  const app = readRenderer("App.tsx");
  assert.ok(app.includes("<CompanionSidebar />"), "App must mount the persistent companion sidebar");
  assert.ok(app.includes("<MuseCompanionStage />"), "App must mount the persistent companion stage");
  assert.ok(app.includes("sidebarCollapsed"), "App must react to the sidebar collapse state");

  const sidebar = readRenderer("components/CompanionSidebar.tsx");
  const header = readRenderer("components/TitleBar.tsx");
  assert.equal(header.includes("<MuseAvatarBadge"), false, "no duplicate pet in workspace");
  assert.ok(sidebar.includes("<MuseAvatarBadge") && sidebar.indexOf("<MuseAvatarBadge") < sidebar.indexOf("<ChatPanel"), "Muse sits above chat");
  for (const id of ["btn-chat-reset", "btn-chat-stop", "btn-sidebar-float", "btn-sidebar-side"]) {
    assert.ok(header.includes(id) && !sidebar.includes(id), id + " belongs in the workspace header");
  }
  assert.ok(sidebar.includes("<ChatPanel"), "the sidebar must render the persistent ChatPanel");
  assert.equal(sidebar.includes("MuseScene"), false, "the sidebar must not own a second figurine");

  const badge = readRenderer("muse/MuseAvatarBadge.tsx");
  assert.ok(badge.includes('data-muse-slot-id="companion"'), "the floating badge is the one stage slot");
  assert.ok(badge.includes('id="btn-muse-nameplate"'), "the badge exposes the nameplate toggle");
  assert.ok(badge.includes("<MusePetBar"), "the badge popover hosts the skin/mood pill bar");
  assert.ok(badge.includes('id="btn-pet-collapse"'), "the badge popover collapses the companion");

  const workshop = readRenderer("panes/WorkshopPane.tsx");
  assert.equal(workshop.includes("<ChatPanel"), false, "Workshop must not duplicate the sidebar ChatPanel");
  assert.ok(workshop.includes("workshop-layout"), "Workshop must use the 3-zone layout");
  assert.ok(workshop.includes("<WorkshopToolRail"), "Workshop must mount the icon tool rail");
  assert.ok(workshop.includes("<UnifiedReviewDrawer"), "Workshop must mount the unified review drawer");

  const companion = readRenderer("muse/MuseCompanionStage.tsx");
  const scenes = companion.match(/<MuseScene[\s>]/g) ?? [];
  assert.equal(scenes.length, 1, "the companion must render exactly one figurine scene");
  assert.ok(companion.includes("data-muse-stage-mode"), "the companion must expose its live stage mode");
  assert.ok(companion.includes("data-muse-live-mood"), "the companion must expose the live mood");
  assert.ok(companion.includes("data-muse-skin={skin}"), "the companion must expose the active skin");
  assert.ok(companion.includes("muse-companion--avatar"), "hero mode must render the circular avatar shell");
  assert.ok(
    companion.includes('[data-muse-slot-id="companion"]'),
    "the stage must measure the sidebar companion slot",
  );
  assert.ok(companion.includes("sidebarCollapsed"), "the stage must fall back when the sidebar collapses");

  const scene = readRenderer("muse/MuseScene.tsx");
  assert.ok(scene.includes("data-muse-skin={skin}"), "the scene stage must expose the active skin");
  assert.ok(scene.includes(".setSkin?.(skin)"), "skin swaps must reach the live renderer");
  assert.ok(scene.includes(".triggerPulse?.()"), "poke/pet impulses must reach the live renderer");

  const bar = readRenderer("muse/MusePetBar.tsx");
  assert.ok(bar.includes("data-muse-pet-status"), "the pill bar must expose the live mood status");
  assert.ok(bar.includes("data-muse-skin-option"), "the pill bar must expose the three skin buttons");
  assert.equal(EMOJI.test(bar), false, "the pet bar must not use emoji icons");

  const rail = readRenderer("components/workshop/WorkshopToolRail.tsx");
  assert.equal(EMOJI.test(rail), false, "the tool rail must not use emoji icons");
});

test("the sidebar collapses with Cmd/Ctrl+backslash and the titlebar exposes the toggle", () => {
  const state = readRenderer("app-state.ts");
  assert.ok(state.includes("sidebarCollapsed"), "shell state must remember the collapsed rail");
  assert.ok(state.includes("toggleSidebar"), "shell state must expose a toggle action");
  assert.ok(state.includes("workshopDrawer"), "shell state must track the single workshop drawer");
  assert.ok(state.includes("accountsSection"), "shell state must track the unified accounts tab");

  const shortcuts = readRenderer("use-tab-shortcuts.ts");
  assert.ok(shortcuts.includes("toggleSidebar"), "the shortcut hook must receive the sidebar toggle");
  assert.ok(shortcuts.includes('event.key === "\\\\"'), "Cmd/Ctrl+backslash must toggle the sidebar");

  const titlebar = readRenderer("components/TitleBar.tsx");
  assert.ok(titlebar.includes('id="btn-toggle-sidebar"'), "the titlebar needs the sidebar toggle");
  assert.ok(titlebar.includes("PanelLeft"), "the sidebar toggle must use the Lucide PanelLeft icon");
  assert.ok(titlebar.includes("toggleSidebar"), "the toggle must call the shell action");
});

test("the stage morph transition is a spring-style easing and respects reduced motion", () => {
  const css = readRenderer("styles/muse.css");
  assert.match(css, /\.muse-companion\s*\{/, "muse.css must define the companion stage shell");
  assert.match(css, /cubic-bezier\(/, "the stage must morph with a spring-style easing curve");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/, "the stage must respect reduced motion");
  assert.ok(css.includes(".muse-pet-bar"), "the compact pet bar must be styled");
  assert.ok(css.includes(".muse-skin-option"), "the skin switcher must be styled");

  const sidebarCss = readRenderer("styles/companion-sidebar.css");
  assert.ok(sidebarCss.includes(".companion-sidebar"), "the persistent rail must be styled");
  assert.ok(sidebarCss.includes(".muse-slot--companion"), "the sidebar companion slot must be styled");
  assert.ok(sidebarCss.includes(".chat-quick-prompt"), "the quick prompt chips must be styled");

  const layoutCss = readRenderer("styles/layout-redesign.css");
  for (const selector of [
    ".today-bento",
    ".today-bento-top",
    ".recent-draft-grid",
    ".workshop-layout",
    ".workshop-inspector",
    ".workshop-tool-rail",
    ".segmented-control",
  ]) {
    assert.ok(layoutCss.includes(selector), `layout-redesign.css missing ${selector}`);
  }
});
