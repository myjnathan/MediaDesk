/**
 * Option A fluffy animal pet engine (Canvas2D). Sprites arrive as alpha-matted
 * WebP bytes through the `muse:read-asset` IPC bridge (never fetch, so the
 * `connect-src 'none'` CSP holds), decode once into an in-memory frame cache,
 * then crossfade, breathe, squish and parallax entirely from the deterministic
 * MusePoseFrame. Colours come only from the resolved palette and the CPU never
 * touches ctx.shadowBlur.
 */
import type {
  MuseMaterialFinish,
  MuseMoodState,
  MusePetSkin,
} from "../../../../../packages/core/src/muse-3d/types.ts";
import { museSkinAssetName, type MuseAssetName } from "../../shared/muse-assets.ts";
import { moodAccentColor } from "./muse-accent.ts";
import { drawMuseFallback } from "./muse-canvas-fallback.ts";
import { hasDecoded, imageFor, preloadSkin } from "./muse-fluffy-assets.ts";
import {
  BURST_MS,
  clamp,
  drawAmbient,
  drawBackdrop,
  drawBurst,
  drawPedestal,
  drawSprite,
  type BurstParticle,
} from "./muse-fluffy-draw.ts";
import type { MuseRenderer } from "./muse-renderer.ts";
import type { MusePalette } from "./muse-tokens.ts";
import type { MuseVrmStatus } from "./muse-vrm-status.ts";

const TAU = Math.PI * 2;
const CROSSFADE_MS = 220;
const BURST_COUNT = 10;

export function createFluffySpriteRenderer(
  canvas: HTMLCanvasElement,
  palette: MusePalette,
  finish: MuseMaterialFinish,
  initialSkin: MusePetSkin,
): MuseRenderer {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Muse fluffy sprite renderer could not acquire a 2d context");
  let skin = initialSkin;
  let animMs = 0;
  let target: MuseAssetName | null = null;
  let previous: MuseAssetName | null = null;
  let fadeStart = 0;
  let impulseAt = -Infinity;
  let pendingBurst = false;
  let lastMood: MuseMoodState | null = null;
  let burst: BurstParticle[] = [];
  preloadSkin(skin);

  const spawnBurst = (mood: MuseMoodState) => {
    const celebrate = mood === "celebrating";
    for (let index = 0; index < BURST_COUNT; index += 1) {
      burst.push({
        angle: (index / BURST_COUNT) * TAU + Math.PI * 0.15,
        speed: 0.55 + 0.35 * ((index % 3) / 2),
        born: animMs,
        heart: celebrate || index % 3 === 0,
      });
    }
  };

  return {
    backend: "canvas2d",
    get vrmStatus(): MuseVrmStatus {
      return target && hasDecoded(target) ? "ready" : "loading";
    },
    resize(width, height, pixelRatio = 1) {
      canvas.width = Math.max(1, Math.round(width * pixelRatio));
      canvas.height = Math.max(1, Math.round(height * pixelRatio));
    },
    setSkin(next) {
      if (next === skin) return;
      skin = next;
      preloadSkin(next);
    },
    triggerPulse() {
      impulseAt = animMs;
      pendingBurst = true;
    },
    draw(frame, dtSeconds, reducedMotion) {
      const width = canvas.width;
      const height = canvas.height;
      if (width <= 1 || height <= 1) return;
      const dt = Number.isFinite(dtSeconds) ? Math.max(0, dtSeconds) : 0;
      if (!reducedMotion) animMs += Math.min(0.1, dt) * 1000;

      const desired = museSkinAssetName(skin, frame.state);
      if (desired !== target) {
        previous = target;
        target = desired;
        fadeStart = animMs;
      }
      if (!reducedMotion && lastMood !== null && lastMood !== frame.state) {
        if (frame.state === "celebrating" || frame.state === "curious") spawnBurst(frame.state);
      }
      lastMood = frame.state;
      if (pendingBurst) {
        pendingBurst = false;
        if (!reducedMotion) spawnBurst(frame.state);
      }
      if (reducedMotion) {
        burst = [];
      } else {
        burst = burst.filter((particle) => animMs - particle.born <= BURST_MS);
      }

      const image = target ? imageFor(target) : null;
      if (!image) {
        // Loading, missing bridge or a headless test: keep a warm pedestal.
        drawMuseFallback(ctx, palette, frame, finish);
        return;
      }

      const unit = Math.min(width, height) / 2.05;
      const accent = moodAccentColor(frame.state, palette);
      const progress = reducedMotion ? 1 : clamp((animMs - fadeStart) / CROSSFADE_MS, 0, 1);
      const priorImage = previous && previous !== target ? imageFor(previous) : null;

      drawBackdrop(ctx, palette, finish, width, height, unit);
      drawPedestal(ctx, accent, width, height, unit, frame);

      const squish = reducedMotion ? 0 : clamp(frame.body.bob, 0, 0.25) * 1.4;
      const squeeze = 0.9 + 0.1 * Math.cos(frame.orbitAngle);
      let scaleX = (1 - squish) * squeeze;
      let scaleY = 1 + squish;
      if (!reducedMotion) {
        const t = (animMs - impulseAt) / 1000;
        if (t >= 0 && t < 0.8) {
          const jelly = Math.exp(-t * 7) * Math.sin(t * 30);
          scaleX *= 1 + jelly * 0.16;
          scaleY *= 1 - jelly * 0.16;
        }
      }
      const rotation =
        (reducedMotion ? 0 : frame.body.tilt * 0.1) + Math.sin(frame.orbitAngle) * 0.08;
      const cx =
        width / 2 +
        (reducedMotion ? 0 : frame.gaze.x * unit * 0.1) +
        Math.sin(frame.orbitAngle) * unit * 0.14;
      const cy =
        height * 0.57 -
        squish * unit * 0.25 -
        (reducedMotion ? 0 : frame.gaze.y * unit * 0.06);
      const size = Math.min(width, height) * 0.8;

      if (priorImage && progress < 1) {
        drawSprite(ctx, priorImage, cx, cy, size, scaleX, scaleY, rotation, 1 - progress);
        drawSprite(ctx, image, cx, cy, size, scaleX, scaleY, rotation, progress);
      } else {
        drawSprite(ctx, image, cx, cy, size, scaleX, scaleY, rotation, 1);
      }

      drawAmbient(ctx, accent, width, height, unit, frame);
      if (!reducedMotion && burst.length > 0) {
        drawBurst(ctx, palette, accent, width, height, unit, burst, animMs);
      }
    },
    dispose() {
      burst = [];
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    },
  };
}
