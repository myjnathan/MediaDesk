import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  MUSE_PREVIEW_DURATION_MS,
  MUSE_PREVIEW_MOODS,
  cycleStageMode,
  effectiveMuseMood,
  resolveStageMode,
  stageModeForTab,
  stageModeLabel,
} from "../apps/desktop/src/renderer-react/muse/muse-stage-mode.ts";
import { MUSE_MOOD_STATES } from "../packages/core/src/muse-3d/state-machine.ts";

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

test("stageModeForTab maps the four panes to hero/dock/corner", () => {
  assert.equal(stageModeForTab("today"), "hero");
  assert.equal(stageModeForTab("workshop"), "dock");
  assert.equal(stageModeForTab("schedule"), "corner");
  assert.equal(stageModeForTab("accounts"), "corner");
});

test("studio wins, then an explicit dock/corner override, then the pane default", () => {
  assert.equal(resolveStageMode("today", null, true), "studio");
  assert.equal(resolveStageMode("today", "corner", true), "studio");
  assert.equal(resolveStageMode("today", "corner", false), "corner");
  assert.equal(resolveStageMode("today", "dock", false), "dock");
  assert.equal(resolveStageMode("workshop", null, false), "dock");
  assert.equal(resolveStageMode("accounts", "hero", false), "hero");
});

test("dock/minimize cycles hero to dock to corner and back to the pane default", () => {
  assert.equal(cycleStageMode("hero"), "dock");
  assert.equal(cycleStageMode("dock"), "corner");
  assert.equal(cycleStageMode("corner"), null);
  assert.equal(cycleStageMode("studio"), null);
});

test("stage labels describe the next dock/minimize step for every mode", () => {
  assert.equal(stageModeLabel("hero"), "停靠到侧边");
  assert.equal(stageModeLabel("dock"), "最小化到角落");
  assert.equal(stageModeLabel("corner"), "恢复自动位置");
  assert.equal(stageModeLabel("studio"), "退出 Motion Studio");
});

test("preview moods cover the radial palette but never replace the live mood", () => {
  assert.deepEqual([...MUSE_PREVIEW_MOODS], ["idle", "curious", "thinking", "celebrating", "alert"]);
  for (const mood of MUSE_PREVIEW_MOODS) {
    assert.ok(MUSE_MOOD_STATES.includes(mood), `${mood} must be a real Muse mood`);
  }
  assert.equal(MUSE_PREVIEW_DURATION_MS, 4_000);
  assert.equal(effectiveMuseMood("writing", "alert"), "alert");
  assert.equal(effectiveMuseMood("writing", null), "writing");
});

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

  const ring = readRenderer("muse/MuseRadialRing.tsx");
  assert.match(ring, /from "lucide-react"/, "the radial ring must use crisp Lucide vector icons");
  assert.equal(EMOJI.test(ring), false, "the radial ring must not use emoji icons");
  for (const action of [
    "preview-idle",
    "preview-curious",
    "preview-thinking",
    "preview-celebrating",
    "preview-alert",
    "studio",
    "pet",
    "poke",
    "dock",
  ]) {
    assert.ok(ring.includes(`data-muse-action="${action}"`), `radial ring is missing the ${action} action`);
  }
});

test("one companion slot lives in the persistent left sidebar on every tab", () => {
  const today = readRenderer("panes/TodayPane.tsx");
  assert.equal(today.includes("data-muse-slot-id"), false, "Today no longer reserves a hero stage slot");
  assert.equal(today.includes("MuseScene"), false, "Today must not mount its own figurine scene");
  assert.ok(today.includes("today-bento"), "Today must use the Bento layout");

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
  assert.ok(sidebar.includes('data-muse-slot-id="companion"'), "the sidebar is the one stage slot");
  assert.ok(sidebar.includes("<ChatPanel"), "the sidebar must render the persistent ChatPanel");
  assert.equal(sidebar.includes("MuseScene"), false, "the sidebar must not own a second figurine");

  const workshop = readRenderer("panes/WorkshopPane.tsx");
  assert.equal(workshop.includes("<ChatPanel"), false, "Workshop must not duplicate the sidebar ChatPanel");
  assert.ok(workshop.includes("workshop-layout"), "Workshop must use the 3-zone layout");
  assert.ok(workshop.includes("<WorkshopToolRail"), "Workshop must mount the icon tool rail");

  const companion = readRenderer("muse/MuseCompanionStage.tsx");
  const scenes = companion.match(/<MuseScene[\s>]/g) ?? [];
  assert.equal(scenes.length, 1, "the companion must render exactly one figurine scene");
  assert.ok(companion.includes("data-muse-stage-mode"), "the companion must expose its live stage mode");
  assert.ok(companion.includes("data-muse-live-mood"), "the companion must expose the live mood separately from previews");
  assert.ok(companion.includes("data-muse-skin={skin}"), "the companion must expose the active skin");
  assert.ok(companion.includes("<MusePetBar"), "the pet stage must mount the skin/mood pill bar");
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

  const studio = readRenderer("muse/MuseStudioShell.tsx");
  assert.ok(studio.includes("宠物皮肤"), "Motion Studio needs its pet-skin group");
  assert.ok(studio.includes("data-muse-skin-option"), "the studio skin buttons must be addressable");
});

test("the sidebar collapses with Cmd/Ctrl+backslash and the titlebar exposes the toggle", () => {
  const state = readRenderer("app-state.ts");
  assert.ok(state.includes("sidebarCollapsed"), "shell state must remember the collapsed rail");
  assert.ok(state.includes("toggleSidebar"), "shell state must expose a toggle action");

  const shortcuts = readRenderer("use-tab-shortcuts.ts");
  assert.ok(shortcuts.includes("toggleSidebar"), "the shortcut hook must receive the sidebar toggle");
  assert.ok(shortcuts.includes("event.key === \"\\\\\""), "Cmd/Ctrl+backslash must toggle the sidebar");

  const titlebar = readRenderer("components/TitleBar.tsx");
  assert.ok(titlebar.includes('id="btn-toggle-sidebar"'), "the titlebar needs the sidebar toggle");
  assert.ok(titlebar.includes("PanelLeft"), "the sidebar toggle must use the Lucide PanelLeft icon");
  assert.ok(titlebar.includes("toggleSidebar"), "the toggle must call the shell action");
});

test("the stage morph transition is a spring-style easing and respects reduced motion", () => {
  const css = readRenderer("styles/muse.css");
  assert.match(css, /\.muse-companion\s*\{/, "muse.css must define the companion stage shell");
  assert.match(css, /\.muse-radial-ring\s*\{/, "muse.css must define the radial action ring");
  assert.match(css, /cubic-bezier\(/, "the stage must morph with a spring-style easing curve");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/, "the stage must respect reduced motion");
  assert.ok(css.includes(".muse-slot--hero"), "the Today hero slot must be styled");
  assert.ok(css.includes(".muse-slot--dock"), "the Workshop dock slot must be styled");
  assert.ok(css.includes(".muse-slot--corner"), "the corner slot must be styled");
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
    ".today-bento-grid",
    ".workshop-layout",
    ".workshop-inspector",
    ".workshop-tool-rail",
    ".editor-toolbar",
  ]) {
    assert.ok(layoutCss.includes(selector), `layout-redesign.css missing ${selector}`);
  }
});
