import { test } from "node:test";
import assert from "node:assert/strict";
import { solveMusePose } from "../packages/core/src/muse-3d/kinematics.ts";
import { createFluffySpriteRenderer } from "../apps/desktop/src/renderer-react/muse/muse-fluffy-sprite.ts";
import type { MusePalette } from "../apps/desktop/src/renderer-react/muse/muse-tokens.ts";
import type {
  MuseMaterialFinish,
  MuseMoodState,
} from "../packages/core/src/muse-3d/types.ts";

const PALETTE: MusePalette = {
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

interface MockContext {
  ctx: CanvasRenderingContext2D;
  calls: string[];
  fills: string[];
  strokes: string[];
  shadowBlurs: number[];
}

function makeGradient(): CanvasGradient {
  const stops: string[] = [];
  return {
    addColorStop: (offset: number, color: string) => {
      stops.push(`${offset}:${color}`);
    },
    toString: () => `gradient(${stops.join(",")})`,
  } as unknown as CanvasGradient;
}

function createMockContext(): MockContext {
  const calls: string[] = [];
  const fills: string[] = [];
  const strokes: string[] = [];
  const shadowBlurs: number[] = [];
  let shadowBlurValue = 0;
  const ctx: Record<string, unknown> = {
    canvas: { width: 1, height: 1 },
    fillStyle: "",
    strokeStyle: "",
    shadowColor: "",
    lineWidth: 1,
    globalAlpha: 1,
    clearRect: () => calls.push("clearRect"),
    fillRect: () => calls.push(`fillRect:${String(ctx.fillStyle)}`),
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
    drawImage: () => calls.push("drawImage"),
    createRadialGradient: makeGradient,
    createLinearGradient: makeGradient,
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

function fakeCanvas(mock: MockContext): HTMLCanvasElement {
  return {
    ownerDocument: { createElement: () => ({ getContext: () => null }) },
    width: 1,
    height: 1,
    getContext: (kind: string) => (kind === "2d" ? mock.ctx : null),
  } as unknown as HTMLCanvasElement;
}

const FAKE_SPRITE = { width: 512, height: 512 } as unknown as ImageBitmap;

function installAssetBridge(): void {
  const scope = globalThis as {
    creatorhub?: { invoke(channel: string, payload?: unknown): Promise<unknown> };
    createImageBitmap?: (blob: Blob) => Promise<ImageBitmap>;
  };
  scope.creatorhub = {
    invoke: async () => ({
      ok: true,
      data: { bytes: new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]) },
    }),
  };
  scope.createImageBitmap = async () => FAKE_SPRITE;
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function idleFrame(mood: MuseMoodState = "idle") {
  return solveMusePose({ state: mood, elapsedMs: 900 });
}

function drawCount(mock: MockContext): number {
  return mock.calls.filter((call) => call === "drawImage").length;
}

test("the sprite engine decodes through the IPC bridge and paints the companion", async () => {
  installAssetBridge();
  const mock = createMockContext();
  const renderer = createFluffySpriteRenderer(fakeCanvas(mock), PALETTE, "porcelain", "sea-otter");
  renderer.resize(320, 240, 1);
  await settle();

  assert.equal(renderer.backend, "canvas2d");
  assert.equal(renderer.vrmStatus, "loading", "the first frame has not picked a pose yet");
  renderer.draw(idleFrame(), 1 / 60, false);
  assert.equal(renderer.vrmStatus, "ready", "the decoded portrait is on screen");
  assert.equal(drawCount(mock), 1);
  assert.ok(
    mock.calls.some((call) => call.includes("0.58:porcelain")),
    "the porcelain backdrop glows from palette tokens",
  );
  assert.ok(mock.shadowBlurs.every((value) => value <= 0), "no CPU Gaussian blur is ever set");
  renderer.dispose();
});

test("the three material finishes paint visibly distinct backdrops", async () => {
  installAssetBridge();
  const signatures = new Set<string>();
  for (const finish of ["porcelain", "liquid-glass", "graphite"] as MuseMaterialFinish[]) {
    const mock = createMockContext();
    const renderer = createFluffySpriteRenderer(fakeCanvas(mock), PALETTE, finish, "red-panda");
    renderer.resize(320, 240, 1);
    await settle();
    renderer.draw(idleFrame(), 1 / 60, false);
    signatures.add([...mock.calls, ...mock.fills, ...mock.strokes].join("|"));
    assert.ok(mock.shadowBlurs.every((value) => value <= 0), `${finish} must stay blur-free`);
    renderer.dispose();
  }
  assert.equal(signatures.size, 3, "each finish must fingerprint differently");
});

test("switching skins crossfades the outgoing pose without rebuilding the canvas", async () => {
  installAssetBridge();
  const mock = createMockContext();
  const renderer = createFluffySpriteRenderer(fakeCanvas(mock), PALETTE, "porcelain", "red-panda");
  renderer.resize(320, 240, 1);
  await settle();
  renderer.draw(idleFrame(), 0, false);
  assert.equal(drawCount(mock), 1);

  mock.calls.length = 0;
  renderer.setSkin?.("ragdoll-kitten");
  await settle();
  renderer.draw(idleFrame(), 0, false);
  assert.equal(drawCount(mock), 2, "the old and new skins are both drawn during the fade");
  assert.equal(renderer.vrmStatus, "ready");
  renderer.dispose();
});

test("a poke spawns a particle burst while reduced motion suppresses it", async () => {
  installAssetBridge();
  const animated = createMockContext();
  const animatedRenderer = createFluffySpriteRenderer(
    fakeCanvas(animated),
    PALETTE,
    "porcelain",
    "red-panda",
  );
  animatedRenderer.resize(320, 240, 1);
  await settle();
  animatedRenderer.draw(idleFrame(), 1 / 60, false);
  animatedRenderer.triggerPulse?.();
  animatedRenderer.draw(idleFrame(), 1 / 60, false);
  assert.ok(
    animated.calls.filter((call) => call === "moveTo").length > 0,
    "the burst draws sparkle polygons after a poke",
  );
  animatedRenderer.dispose();

  const frozen = createMockContext();
  const frozenRenderer = createFluffySpriteRenderer(
    fakeCanvas(frozen),
    PALETTE,
    "porcelain",
    "red-panda",
  );
  frozenRenderer.resize(320, 240, 1);
  await settle();
  frozenRenderer.draw(idleFrame(), 1 / 60, true);
  frozenRenderer.triggerPulse?.();
  frozenRenderer.draw(idleFrame(), 1 / 60, true);
  assert.equal(
    frozen.calls.filter((call) => call === "moveTo").length,
    0,
    "reduced motion never spawns a burst",
  );
  frozenRenderer.dispose();
});

test("reduced motion freezes the crossfade, parallax and time so frames are identical", async () => {
  installAssetBridge();
  const mock = createMockContext();
  const renderer = createFluffySpriteRenderer(
    fakeCanvas(mock),
    PALETTE,
    "graphite",
    "ragdoll-kitten",
  );
  renderer.resize(320, 240, 1);
  await settle();
  const frame = solveMusePose({
    state: "syncing",
    elapsedMs: 2_400,
    cursor: { x: 0.9, y: -0.6 },
    drag: { active: true, deltaX: 4, velocity: 2 },
    reducedMotion: true,
    orbitAngle: 0.8,
  });

  renderer.draw(frame, 1 / 60, true);
  const first = { calls: [...mock.calls], fills: [...mock.fills], strokes: [...mock.strokes] };
  mock.calls.length = 0;
  mock.fills.length = 0;
  mock.strokes.length = 0;
  renderer.draw(frame, 1 / 60, true);

  assert.deepEqual(
    { calls: mock.calls, fills: mock.fills, strokes: mock.strokes },
    first,
    "consecutive reduced-motion frames must be byte-identical",
  );
  assert.equal(drawCount(mock), 1, "no crossfade ghost under reduced motion");
  renderer.dispose();
});
