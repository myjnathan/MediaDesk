import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { solveMusePose } from "../packages/core/src/muse-3d/kinematics.ts";
import {
  MUSE_TOKEN_NAMES,
  readMusePalette,
  resolveColorToken,
  type MusePalette,
} from "../apps/desktop/src/renderer-react/muse/muse-tokens.ts";
import { moodAccentColor } from "../apps/desktop/src/renderer-react/muse/muse-accent.ts";
import { drawMuseFallback } from "../apps/desktop/src/renderer-react/muse/muse-canvas-fallback.ts";
import {
  createMuseRenderer,
  detectWebGLSupport,
} from "../apps/desktop/src/renderer-react/muse/muse-renderer.ts";
import {
  MUSE_ANIMATION_ASSETS,
  MUSE_BLINK_INTERVAL_MS,
  MUSE_CROSSFADE_SECONDS,
  MUSE_MOOD_CLIPS,
  MUSE_MOOD_TIME_SCALE,
  museBlinkWeight,
  museExpressionWeights,
} from "../apps/desktop/src/renderer-react/muse/muse-vrm-map.ts";
import {
  MUSE_VRM_FOV,
  MUSE_VRM_ORBIT_RADIUS,
  computeMuseVrmFraming,
  museVrmFinishTint,
} from "../apps/desktop/src/renderer-react/muse/muse-vrm-framing.ts";
import type { MuseMaterialFinish, MuseMoodState } from "../packages/core/src/muse-3d/types.ts";
import {
  MUSE_ASSET_NAMES,
  MUSE_PET_POSES,
  MUSE_PET_SKINS,
  isMuseAssetName,
  isMusePetSkin,
  museSkinAssetName,
} from "../apps/desktop/src/shared/muse-assets.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const MUSE_DIR = path.join(ROOT, "apps/desktop/src/renderer-react/muse");
const BANNED_ORANGE = /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b|rgba?\(\s*255\s*,\s*(?:149|159|140|115)\s*,/i;
const RAW_HEX = /#[0-9a-fA-F]{3,8}\b/;
const RAW_FN = /\b(?:rgba?|hsla?)\s*\(/;
const RAW_NUMBER_HEX = /\b0x[0-9a-fA-F]{6,8}\b/;

const MOODS: readonly MuseMoodState[] = [
  "idle",
  "curious",
  "listening",
  "thinking",
  "writing",
  "syncing",
  "celebrating",
  "alert",
  "sleeping",
];

const ANIMATION_NAMES = [
  "animations/idle.vrma",
  "animations/idle-alt.vrma",
  "animations/thinking.vrma",
  "animations/clapping.vrma",
  "animations/look-around.vrma",
  "animations/sleepy.vrma",
  "animations/relax.vrma",
  "animations/surprised.vrma",
  "animations/jump.vrma",
] as const;

function palette(): MusePalette {
  return {
    porcelain: "porcelain",
    porcelainShade: "porcelain-shade",
    blush: "blush",
    visor: "visor",
    glassCyan: "glass-cyan",
    glassRim: "glass-rim",
    graphite: "graphite",
    graphiteEdge: "graphite-edge",
    graphiteHighlight: "graphite-highlight",
    mint: "mint",
    rose: "rose",
    pedestal: "pedestal",
    core: "core",
    coreStrong: "core-strong",
    text: "text",
    fleece: "fleece",
    fleeceShade: "fleece-shade",
    earInner: "ear-inner",
    nose: "nose",
    eyeIris: "eye-iris",
  };
}

interface MockContext {
  ctx: CanvasRenderingContext2D;
  calls: string[];
  fills: string[];
  strokes: string[];
  shadowBlurs: number[];
}

function createMockContext(width: number, height: number): MockContext {
  const calls: string[] = [];
  const fills: string[] = [];
  const strokes: string[] = [];
  const shadowBlurs: number[] = [];
  let shadowBlurValue = 0;
  const ctx: Record<string, unknown> = {
    canvas: { width, height },
    fillStyle: "",
    strokeStyle: "",
    shadowColor: "",
    lineWidth: 1,
    lineCap: "butt",
    globalAlpha: 1,
    clearRect: () => calls.push("clearRect"),
    save: () => calls.push("save"),
    restore: () => calls.push("restore"),
    translate: () => calls.push("translate"),
    rotate: () => calls.push("rotate"),
    scale: () => calls.push("scale"),
    beginPath: () => calls.push("beginPath"),
    closePath: () => calls.push("closePath"),
    ellipse: () => calls.push("ellipse"),
    arc: () => calls.push("arc"),
    moveTo: () => calls.push("moveTo"),
    lineTo: () => calls.push("lineTo"),
    fill: () => {
      calls.push("fill");
      fills.push(String(ctx.fillStyle));
    },
    stroke: () => {
      calls.push("stroke");
      strokes.push(String(ctx.strokeStyle));
    },
  };
  Object.defineProperty(ctx, "shadowBlur", {
    get: () => shadowBlurValue,
    set: (value: number) => {
      shadowBlurValue = value;
      shadowBlurs.push(value);
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, fills, strokes, shadowBlurs };
}

test("three and the pixiv VRM stack are devDependencies", () => {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.ok(pkg.devDependencies?.three, "three must be installed");
  assert.ok(pkg.devDependencies?.["@types/three"], "@types/three must be installed");
  assert.ok(pkg.devDependencies?.["@pixiv/three-vrm"], "@pixiv/three-vrm must be installed");
  assert.ok(
    pkg.devDependencies?.["@pixiv/three-vrm-animation"],
    "@pixiv/three-vrm-animation must be installed",
  );
});

test("renderer muse sources contain no raw hex/rgb/hsl colour literals", () => {
  const files = [
    ...readdirSync(MUSE_DIR)
      .filter((name) => name.endsWith(".ts") || name.endsWith(".tsx"))
      .map((name) => path.join(MUSE_DIR, name)),
    path.join(ROOT, "apps/desktop/src/renderer-react/styles/muse.css"),
  ];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.equal(RAW_HEX.test(source), false, `${path.basename(file)} uses a raw hex colour`);
    assert.equal(RAW_FN.test(source), false, `${path.basename(file)} uses a raw rgb/hsl colour`);
    assert.equal(RAW_NUMBER_HEX.test(source), false, `${path.basename(file)} uses a numeric hex colour`);
  }
});

test("design tokens expose a Muse palette with no orange and every alias derived", () => {
  const css = readFileSync(path.join(ROOT, "apps/desktop/src/renderer/design-tokens.css"), "utf8");
  assert.equal(BANNED_ORANGE.test(css), false, "design tokens must never contain orange");
  const museLines = css.split("\n").filter((line) => line.trim().startsWith("--muse-"));
  assert.ok(museLines.length >= 14, `expected the full Muse token block, found ${museLines.length}`);
  for (const token of Object.values(MUSE_TOKEN_NAMES)) {
    const line = museLines.find((entry) => entry.trim().startsWith(`${token}:`));
    assert.ok(line, `${token} is missing from design-tokens.css`);
    assert.match(line ?? "", /var\(--[a-z0-9-]+\)/i, `${token} must derive from a core token`);
  }
});

test("resolveColorToken follows var() alias chains to a literal", () => {
  const values: Record<string, string> = {
    "--muse-core": "var(--brand-blue)",
    "--brand-blue": " var(--deep-blue) ",
    "--deep-blue": "resolved-blue",
  };
  assert.equal(resolveColorToken(values["--muse-core"], (name) => values[name] ?? ""), "resolved-blue");
});

test("resolveColorToken rejects an alias cycle instead of looping forever", () => {
  const values: Record<string, string> = {
    "--a": "var(--b)",
    "--b": "var(--a)",
  };
  assert.throws(() => resolveColorToken(values["--a"], (name) => values[name] ?? ""), /too deep/);
});

test("readMusePalette resolves every token and fails loudly when one is missing", () => {
  const values = Object.fromEntries(
    Object.values(MUSE_TOKEN_NAMES).map((token) => [token, "colour-from-token"]),
  );
  const resolved = readMusePalette((name) => values[name] ?? "");
  for (const [key, token] of Object.entries(MUSE_TOKEN_NAMES) as Array<[keyof MusePalette, string]>) {
    assert.equal(resolved[key], "colour-from-token", `${token} should resolve`);
  }
  assert.throws(() => readMusePalette((name) => (name === "--muse-core" ? "" : "x")), /--muse-core/);
});

test("moodAccentColor maps alert to rose, celebration to mint, otherwise core", () => {
  const p = palette();
  assert.equal(moodAccentColor("alert", p), "rose");
  assert.equal(moodAccentColor("celebrating", p), "mint");
  assert.equal(moodAccentColor("thinking", p), "core");
  assert.equal(moodAccentColor("idle", p), "core");
});

test("Canvas2D fallback paints the fleece silhouette using palette colours and a mood accent", () => {
  const p = palette();
  const idle = createMockContext(320, 240);
  drawMuseFallback(idle.ctx, p, solveMusePose({ state: "idle", elapsedMs: 1200 }));
  assert.ok(idle.calls.includes("fill"), "the fallback must fill the figurine");
  assert.ok(idle.calls.includes("stroke"), "the fallback must stroke the pedestal ring");
  assert.ok(idle.fills.includes("fleece"), "the fleece silhouette uses the fleece token");
  assert.ok(idle.fills.includes("eye-iris"), "the lamb paints glossy ocean eyes");
  assert.ok(idle.fills.includes("porcelain"), "the eyes carry crisp white catchlights");
  assert.ok(idle.strokes.includes("core") || idle.fills.includes("core"), "idle star uses the core token");

  const alert = createMockContext(320, 240);
  drawMuseFallback(alert.ctx, p, solveMusePose({ state: "alert", elapsedMs: 500 }));
  assert.ok(alert.fills.includes("rose"), "alert paints the star with the rose token");
});

test("detectWebGLSupport probes contexts with failIfMajorPerformanceCaveat", () => {
  const calls: Array<{ kind: string; options?: { failIfMajorPerformanceCaveat?: boolean } }> = [];
  const fakeDoc = {
    createElement: () => ({
      getContext: (kind: string, options?: { failIfMajorPerformanceCaveat?: boolean }) => {
        calls.push({ kind, options });
        return null;
      },
    }),
  } as unknown as Document;
  assert.equal(detectWebGLSupport(fakeDoc), false);
  assert.ok(calls.length > 0, "detectWebGLSupport must probe a WebGL context");
  for (const call of calls) {
    assert.deepEqual(
      call.options,
      { failIfMajorPerformanceCaveat: true },
      `${call.kind} probe must reject software SwiftShader rendering`,
    );
  }
});

test("drawMuseFallback tints the fleece and ear lining per material finish", () => {
  const p = palette();
  const pose = solveMusePose({ state: "idle", elapsedMs: 900 });
  const cases = [
    ["porcelain", "fleece"],
    ["liquid-glass", "glass-cyan"],
    ["graphite", "graphite"],
  ] as const;
  for (const [finish, token] of cases) {
    const mock = createMockContext(320, 240);
    drawMuseFallback(mock.ctx, p, pose, finish);
    assert.ok(mock.fills.includes(token), `${finish} fleece should fill with ${token}`);
    assert.ok(mock.fills.includes("ear-inner"), `${finish} should paint the pink inner ear`);
    assert.ok(mock.fills.includes("nose"), `${finish} should paint the cocoa nose and smile`);
  }
});

test("drawMuseFallback never uses a CPU Gaussian shadow blur across moods and finishes", () => {
  const p = palette();
  const finishes = ["porcelain", "liquid-glass", "graphite"] as const;
  for (const state of MOODS) {
    for (const finish of finishes) {
      const mock = createMockContext(320, 240);
      drawMuseFallback(mock.ctx, p, solveMusePose({ state, elapsedMs: 700 }), finish);
      assert.ok(
        mock.shadowBlurs.every((value) => value <= 0),
        `${state}/${finish} must not blur via ctx.shadowBlur`,
      );
      const accent = moodAccentColor(state, p);
      assert.ok(mock.fills.includes(accent), `${state}/${finish} must paint the crystal star in ${accent}`);
      assert.ok(mock.strokes.includes(accent), `${state}/${finish} must paint the collar ring in ${accent}`);
      assert.ok(
        mock.fills.includes("eye-iris") || mock.strokes.includes("eye-iris"),
        `${state}/${finish} must paint the ocean eyes or happy crescents`,
      );
      assert.ok(mock.calls.filter((call) => call === "ellipse").length >= 6, `${state}/${finish} must draw fleece puffs, eyes and star`);
    }
  }
});

test("createMuseRenderer defaults to the Option A fluffy sprite engine on Canvas2D", () => {
  const mock = createMockContext(280, 200);
  const fakeDoc = {
    createElement: () => ({ getContext: () => null }),
  };
  const fakeCanvas = {
    ownerDocument: fakeDoc,
    width: 1,
    height: 1,
    getContext: (kind: string) => (kind === "2d" ? mock.ctx : null),
  } as unknown as HTMLCanvasElement;

  const renderer = createMuseRenderer(fakeCanvas, palette(), "porcelain");
  assert.equal(renderer.backend, "canvas2d");
  assert.equal(renderer.vrmStatus, "loading", "no decoded sprite yet means loading");
  assert.equal(typeof renderer.setSkin, "function", "skins swap in place");
  assert.equal(typeof renderer.triggerPulse, "function", "poke/pet drives a jelly impulse");
  renderer.resize(280, 200, 2);
  renderer.draw(solveMusePose({ state: "idle", elapsedMs: 800 }), 1 / 60, false);
  assert.ok(mock.calls.includes("fill"), "without a sprite the warm pedestal placeholder draws");
  assert.ok(mock.shadowBlurs.every((value) => value <= 0), "the sprite engine never blurs via shadowBlur");
  renderer.dispose();
});

test("the bundled asset allowlist is exact and rejects traversal or aliases", () => {
  const skinNames = MUSE_PET_SKINS.flatMap((skin) =>
    MUSE_PET_POSES.map((pose) => `skins/${skin}/${pose}.webp`),
  );
  assert.deepEqual(
    [...MUSE_ASSET_NAMES],
    ["companion.vrm", ...ANIMATION_NAMES, ...skinNames],
  );
  assert.equal(MUSE_ASSET_NAMES.length, 28, "10 rig assets plus 18 fluffy sprites");
  assert.equal(isMuseAssetName("companion.vrm"), true);
  assert.equal(isMuseAssetName("animations/jump.vrma"), true);
  assert.equal(isMuseAssetName("skins/sea-otter/sleeping.webp"), true);
  for (const bad of [
    "",
    "companion.glb",
    "companion.vrm.bak",
    "animations/idle.glb",
    "../companion.vrm",
    "animations/../companion.vrm",
    "./companion.vrm",
    "/etc/passwd",
    "animations\\idle.vrma",
    "skins/red-panda/idle.png",
    "skins/corgi/idle.webp",
    42,
    null,
    undefined,
  ]) {
    assert.equal(isMuseAssetName(bad), false, `${String(bad)} must not pass the allowlist`);
  }
});

test("the nine moods and three skins collapse onto the six authored sprite poses", () => {
  assert.deepEqual([...MUSE_PET_SKINS], ["red-panda", "sea-otter", "ragdoll-kitten"]);
  assert.deepEqual(
    [...MUSE_PET_POSES],
    ["idle", "thinking", "writing", "celebrating", "sleeping", "alert"],
  );
  const expectedPose: Record<MuseMoodState, string> = {
    idle: "idle",
    listening: "idle",
    curious: "thinking",
    thinking: "thinking",
    writing: "writing",
    syncing: "writing",
    celebrating: "celebrating",
    sleeping: "sleeping",
    alert: "alert",
  };
  for (const skin of MUSE_PET_SKINS) {
    for (const mood of MOODS) {
      const name = museSkinAssetName(skin, mood);
      assert.equal(name, `skins/${skin}/${expectedPose[mood]}.webp`, `${skin}/${mood}`);
      assert.equal(isMuseAssetName(name), true, `${name} must be allowlisted`);
    }
  }
  for (const bad of ["", "corgi", "red_panda", "red-panda "]) {
    assert.equal(isMusePetSkin(bad), false, `${JSON.stringify(bad)} is not a skin`);
  }
});

test("all nine moods map to a bundled motion clip with a 0.35s crossfade", () => {
  assert.equal(MUSE_ANIMATION_ASSETS.length, 9);
  assert.deepEqual([...MUSE_ANIMATION_ASSETS], [...ANIMATION_NAMES]);
  assert.equal(MUSE_CROSSFADE_SECONDS, 0.35);
  assert.equal(Object.keys(MUSE_MOOD_CLIPS).length, MOODS.length);
  for (const mood of MOODS) {
    const clip = MUSE_MOOD_CLIPS[mood];
    assert.ok(
      (ANIMATION_NAMES as readonly string[]).includes(clip),
      `${mood} maps to a bundled clip (${clip})`,
    );
  }
  assert.equal(MUSE_MOOD_CLIPS.idle, "animations/idle.vrma");
  assert.equal(MUSE_MOOD_CLIPS.curious, "animations/look-around.vrma");
  assert.equal(MUSE_MOOD_CLIPS.listening, "animations/idle-alt.vrma");
  assert.equal(MUSE_MOOD_CLIPS.thinking, "animations/thinking.vrma");
  assert.equal(MUSE_MOOD_CLIPS.writing, "animations/relax.vrma");
  assert.equal(MUSE_MOOD_CLIPS.syncing, "animations/idle-alt.vrma");
  assert.equal(MUSE_MOOD_CLIPS.celebrating, "animations/jump.vrma");
  assert.equal(MUSE_MOOD_CLIPS.alert, "animations/look-around.vrma");
  assert.equal(MUSE_MOOD_CLIPS.sleeping, "animations/relax.vrma");
});

test("sleep plays its relax clip at a slow one-third speed", () => {
  for (const mood of MOODS) {
    assert.equal(
      MUSE_MOOD_TIME_SCALE[mood],
      mood === "sleeping" ? 0.35 : 1,
      `${mood} runs at its expected playback rate`,
    );
  }
});

test("expression weights layer the canonical preset for every mood", () => {
  assert.deepEqual(museExpressionWeights("idle", 0.4), { relaxed: 0.18, blink: 0.4 });
  assert.deepEqual(museExpressionWeights("curious", 0.2), { happy: 0.35, blink: 0.2 });
  assert.deepEqual(museExpressionWeights("listening", 0.1), { relaxed: 0.35, blink: 0.1 });
  assert.deepEqual(museExpressionWeights("thinking", 0.9), { relaxed: 0.12 });
  assert.deepEqual(museExpressionWeights("writing", 0.3), { happy: 0.18, blink: 0.3 });
  assert.deepEqual(museExpressionWeights("syncing", 0.5), { happy: 0.35, blink: 0.5 });
  assert.deepEqual(museExpressionWeights("celebrating", 0.6), { happy: 0.95 });
  assert.deepEqual(museExpressionWeights("alert", 0.2), { surprised: 0.75, angry: 0.25 });
  assert.deepEqual(museExpressionWeights("sleeping", 0), { blink: 1, relaxed: 0.55 });
});

test("the blink pulse stays flat then peaks once per interval and ignores bad input", () => {
  assert.equal(museBlinkWeight(0), 0);
  assert.equal(museBlinkWeight(1_000), 0);
  assert.equal(museBlinkWeight(MUSE_BLINK_INTERVAL_MS - 200), 0);
  assert.equal(museBlinkWeight(MUSE_BLINK_INTERVAL_MS), 0);
  const peak = museBlinkWeight(MUSE_BLINK_INTERVAL_MS - 70);
  assert.ok(Math.abs(peak - 1) < 1e-9, `the pulse should peak at 1 (got ${peak})`);
  const rising = museBlinkWeight(MUSE_BLINK_INTERVAL_MS - 105);
  const falling = museBlinkWeight(MUSE_BLINK_INTERVAL_MS - 35);
  assert.ok(rising > 0 && rising < peak, "the pulse rises before the peak");
  assert.ok(falling > 0 && falling < peak, "the pulse falls after the peak");
  assert.equal(museBlinkWeight(Number.NaN), 0);
  assert.equal(museBlinkWeight(-5), 0);
  assert.equal(museBlinkWeight(500, 100), 0);
  assert.equal(museBlinkWeight(500, Number.POSITIVE_INFINITY), 0);
});

test("portrait framing crops the head and chest from the measured head height", () => {
  assert.equal(MUSE_VRM_ORBIT_RADIUS, 1.42);
  assert.equal(MUSE_VRM_FOV, 32);
  const framing = computeMuseVrmFraming(1.4);
  assert.equal(framing.headY, 1.4);
  assert.ok(Math.abs(framing.lookAtY - 1.28) < 1e-9, "look-at point sits 0.12 below the head");
  assert.ok(Math.abs(framing.cameraHeight - 1.43) < 1e-9, "camera sits 0.03 above the head");
  assert.equal(framing.orbitRadius, 1.42);
  assert.equal(framing.fov, 32);
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, 0, -1, 0.2]) {
    const safe = computeMuseVrmFraming(bad);
    assert.equal(safe.headY, 1.4, `${bad} must fall back to the default head height`);
    assert.ok(safe.lookAtY < safe.headY, "the look-at point sits below the head");
    assert.ok(safe.cameraHeight > safe.headY, "the camera sits just above the head");
  }
});

test("the three finishes tint the VRM distinctly or leave porcelain untouched", () => {
  const p = palette();
  assert.equal(museVrmFinishTint("porcelain", p), null);
  const glass = museVrmFinishTint("liquid-glass", p);
  const graphite = museVrmFinishTint("graphite", p);
  assert.ok(glass && graphite);
  assert.equal(glass.token, "glass-cyan");
  assert.equal(graphite.token, "graphite");
  assert.notEqual(glass.token, graphite.token);
  assert.ok(glass.strength > 0 && glass.strength < 1);
  assert.ok(graphite.strength > glass.strength);
  for (const finish of ["porcelain", "liquid-glass", "graphite"] as MuseMaterialFinish[]) {
    const tint = museVrmFinishTint(finish, p);
    if (tint) assert.ok(tint.strength >= 0 && tint.strength <= 1, `${finish} strength in range`);
  }
});
