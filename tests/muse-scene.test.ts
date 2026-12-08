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

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const MUSE_DIR = path.join(ROOT, "apps/desktop/src/renderer-react/muse");
const BANNED_ORANGE = /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b|rgba?\(\s*255\s*,\s*(?:149|159|140|115)\s*,/i;
const RAW_HEX = /#[0-9a-fA-F]{3,8}\b/;
const RAW_FN = /\b(?:rgba?|hsla?)\s*\(/;
const RAW_NUMBER_HEX = /\b0x[0-9a-fA-F]{6,8}\b/;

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

test("three and @types/three are devDependencies", () => {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.ok(pkg.devDependencies?.three, "three must be installed");
  assert.ok(pkg.devDependencies?.["@types/three"], "@types/three must be installed");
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

test("Canvas2D fallback paints the figurine using palette colours and a mood accent", () => {
  const p = palette();
  const idle = createMockContext(320, 240);
  drawMuseFallback(idle.ctx, p, solveMusePose({ state: "idle", elapsedMs: 1200 }));
  assert.ok(idle.calls.includes("fill"), "the fallback must fill the figurine");
  assert.ok(idle.calls.includes("stroke"), "the fallback must stroke the pedestal ring");
  assert.ok(idle.fills.includes("porcelain"), "the silhouette uses the porcelain token");
  assert.ok(idle.strokes.includes("core") || idle.fills.includes("core"), "idle core uses the core token");

  const alert = createMockContext(320, 240);
  drawMuseFallback(alert.ctx, p, solveMusePose({ state: "alert", elapsedMs: 500 }));
  assert.ok(alert.fills.includes("rose"), "alert paints with the rose token");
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

test("drawMuseFallback tints the shell and visor per material finish", () => {
  const p = palette();
  const pose = solveMusePose({ state: "idle", elapsedMs: 900 });
  const cases = [
    ["porcelain", "porcelain"],
    ["liquid-glass", "glass-cyan"],
    ["graphite", "graphite"],
  ] as const;
  for (const [finish, token] of cases) {
    const mock = createMockContext(320, 240);
    drawMuseFallback(mock.ctx, p, pose, finish);
    assert.ok(mock.fills.includes(token), `${finish} shell should fill with ${token}`);
    assert.ok(mock.fills.includes("visor"), `${finish} should paint the dark-glass visor`);
  }
});

test("drawMuseFallback never uses a CPU Gaussian shadow blur across moods and finishes", () => {
  const p = palette();
  const moods = ["idle", "curious", "listening", "thinking", "writing", "syncing", "celebrating", "alert", "sleeping"] as const;
  const finishes = ["porcelain", "liquid-glass", "graphite"] as const;
  for (const state of moods) {
    for (const finish of finishes) {
      const mock = createMockContext(320, 240);
      drawMuseFallback(mock.ctx, p, solveMusePose({ state, elapsedMs: 700 }), finish);
      assert.ok(
        mock.shadowBlurs.every((value) => value <= 0),
        `${state}/${finish} must not blur via ctx.shadowBlur`,
      );
      const accent = moodAccentColor(state, p);
      assert.ok(mock.fills.includes(accent), `${state}/${finish} must paint the eyes and chest core in ${accent}`);
      assert.ok(mock.strokes.includes(accent), `${state}/${finish} must paint the pedestal ring in ${accent}`);
      assert.ok(mock.fills.includes("visor"), `${state}/${finish} must paint the dark-glass visor`);
      assert.ok(mock.calls.filter((call) => call === "ellipse").length >= 4, `${state}/${finish} must draw shell, eyes and core`);
    }
  }
});

test("createMuseRenderer falls back to Canvas2D when WebGL is unavailable", () => {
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
  renderer.resize(280, 200, 2);
  renderer.draw(solveMusePose({ state: "idle", elapsedMs: 800 }));
  assert.ok(mock.calls.includes("fill"), "fallback renderer draws a frame");
  renderer.dispose();
});
