/**
 * Canvas2D fallback for machines without WebGL: the same fluffy cloud-lamb,
 * painted with scalloped fleece puffs, drooping lop ears with pink lining,
 * glossy ocean eyes with twin catchlights, a cocoa :3 smile, dangling feet, a
 * translucent ice-blue collar and a hovering crystal star. Colours resolve
 * only from the Muse palette and the CPU never blurs a shadow.
 */
import type {
  MuseMaterialFinish,
  MuseMoodState,
  MusePoseFrame,
} from "../../../../../packages/core/src/muse-3d/types.ts";
import { moodAccentColor } from "./muse-accent.ts";
import {
  drawEar,
  drawEye,
  drawStar,
  ellipse,
  finishPalette,
} from "./muse-canvas-shapes.ts";
import type { MuseRenderer } from "./muse-renderer.ts";
import type { MusePalette } from "./muse-tokens.ts";

const TAU = Math.PI * 2;
const PARTICLE_COUNT = 8;

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** Paint one deterministic frame of the fluffy cloud-lamb onto a 2D context. */
export function drawMuseFallback(
  ctx: CanvasRenderingContext2D,
  palette: MusePalette,
  frame: MusePoseFrame,
  finish: MuseMaterialFinish = "porcelain",
): void {
  const width = ctx.canvas.width;
  const height = ctx.canvas.height;
  const unit = Math.min(width, height) / 2.05;
  const parallax = Math.sin(frame.orbitAngle) * unit * 0.08;
  const cx = width / 2 + frame.gaze.x * unit * 0.1 + parallax;
  const cy = height * 0.56;
  const accent = moodAccentColor(frame.state, palette);
  const { shell, face, rim } = finishPalette(palette, finish);
  const state: MuseMoodState = frame.state;
  const happy = state === "celebrating" || state === "sleeping";
  const ringScale = frame.pedestal.ringScale;

  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.lineCap = "round";

  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.2 * clamp(frame.pedestal.ringGlow, 0, 1);
  ctx.lineWidth = unit * 0.12;
  ellipse(ctx, cx, cy + unit * 0.84, unit * 0.6 * ringScale, unit * 0.14 * ringScale);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.lineWidth = unit * 0.03;
  ellipse(ctx, cx, cy + unit * 0.84, unit * 0.6 * ringScale, unit * 0.14 * ringScale);
  ctx.stroke();

  ctx.save();
  ctx.translate(cx, cy - frame.body.bob * unit * 0.28);
  ctx.rotate(frame.body.tilt * 0.1);

  ctx.fillStyle = shell;
  const tailX = Math.sin(frame.orbitAngle) * unit * 0.24;
  ellipse(ctx, tailX, unit * 0.12, unit * 0.15, unit * 0.15);
  ctx.fill();
  ellipse(ctx, -unit * 0.16, unit * 0.56, unit * 0.12, unit * 0.09);
  ctx.fill();
  ellipse(ctx, unit * 0.16, unit * 0.56, unit * 0.12, unit * 0.09);
  ctx.fill();

  for (const [side, swing] of [
    [-1, frame.arms.leftPitch],
    [1, frame.arms.rightPitch],
  ] as const) {
    ctx.save();
    ctx.translate(side * unit * 0.4, unit * 0.12);
    ctx.rotate(side * (0.2 + swing * 0.5));
    ellipse(ctx, 0, unit * 0.14, unit * 0.1, unit * 0.2);
    ctx.fill();
    ctx.restore();
  }

  ellipse(ctx, 0, unit * 0.15, unit * 0.42, unit * 0.5);
  ctx.fill();

  ctx.globalAlpha = 0.42 + clamp(frame.pedestal.ringGlow, 0, 1) * 0.38;
  ctx.strokeStyle = accent;
  ctx.lineWidth = unit * 0.045;
  ellipse(ctx, 0, -unit * 0.02, unit * 0.32 * ringScale, unit * 0.1 * ringScale);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = rim;
  ctx.lineWidth = unit * 0.015;
  ctx.stroke();

  ctx.save();
  ctx.rotate(frame.head.roll * 0.35);
  ctx.translate(frame.head.yaw * unit * 0.1, -unit * 0.5 + frame.head.pitch * unit * 0.12);

  drawEar(ctx, -1, unit, shell, palette.earInner);
  drawEar(ctx, 1, unit, shell, palette.earInner);

  ctx.fillStyle = shell;
  for (let puff = 0; puff < 10; puff += 1) {
    const angle = (puff / 10) * TAU;
    ellipse(
      ctx,
      Math.cos(angle) * unit * 0.28,
      Math.sin(angle) * unit * 0.24,
      unit * 0.12,
      unit * 0.115,
    );
    ctx.fill();
  }

  ctx.fillStyle = face;
  ellipse(ctx, 0, 0, unit * 0.27, unit * 0.25);
  ctx.fill();

  ctx.fillStyle = palette.blush;
  ctx.globalAlpha = 0.4;
  ellipse(ctx, -unit * 0.19, unit * 0.08, unit * 0.075, unit * 0.045);
  ctx.fill();
  ellipse(ctx, unit * 0.19, unit * 0.08, unit * 0.075, unit * 0.045);
  ctx.fill();
  ctx.globalAlpha = 1;

  drawEye(ctx, -1, unit, palette, frame.eyes.openness, happy);
  drawEye(ctx, 1, unit, palette, frame.eyes.openness, happy);

  ctx.fillStyle = palette.nose;
  ctx.beginPath();
  ctx.moveTo(-unit * 0.035, unit * 0.11);
  ctx.lineTo(unit * 0.035, unit * 0.11);
  ctx.lineTo(0, unit * 0.15);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = palette.nose;
  ctx.lineWidth = unit * 0.012;
  ctx.beginPath();
  ctx.moveTo(-unit * 0.056, unit * 0.17);
  ctx.arc(-unit * 0.028, unit * 0.17, unit * 0.028, Math.PI, TAU);
  ctx.moveTo(unit * 0.056, unit * 0.17);
  ctx.arc(unit * 0.028, unit * 0.17, unit * 0.028, Math.PI, TAU);
  ctx.stroke();
  ctx.restore();

  drawStar(ctx, unit, accent, frame.pedestal.spin);

  ctx.fillStyle = accent;
  ctx.globalAlpha = clamp(frame.particles.opacity, 0, 1);
  for (let index = 0; index < PARTICLE_COUNT; index += 1) {
    const angle = (index / PARTICLE_COUNT) * TAU + frame.particles.phase * TAU;
    const radius = unit * (0.86 + 0.16 * Math.sin(index * 1.7));
    ellipse(
      ctx,
      Math.cos(angle) * radius,
      unit * 0.16 + Math.sin(angle) * radius * 0.5,
      unit * 0.028,
      unit * 0.028,
    );
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  ctx.restore();
  ctx.restore();
}

/** Renderer wrapper for machines without WebGL; paints at the caller's pace. */
export function createCanvas2DRenderer(
  canvas: HTMLCanvasElement,
  palette: MusePalette,
  finish: MuseMaterialFinish,
): MuseRenderer {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Muse Canvas2D fallback could not acquire a 2d context");
  return {
    backend: "canvas2d",
    vrmStatus: "fallback",
    resize(width, height, pixelRatio = 1) {
      canvas.width = Math.max(1, Math.round(width * pixelRatio));
      canvas.height = Math.max(1, Math.round(height * pixelRatio));
    },
    draw(frame) {
      drawMuseFallback(ctx, palette, frame, finish);
    },
    dispose() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    },
  };
}
