/**
 * Canvas2D fallback for machines without WebGL. It paints the same porcelain
 * silhouette, glowing blue core, mood-tinted pedestal ring and blinking eyes,
 * using only resolved Muse palette colours. The material finish tints the shell
 * and visor rim so the three finishes stay visually distinct on the fallback.
 */
import type {
  MuseMaterialFinish,
  MusePoseFrame,
} from "../../../../../packages/core/src/muse-3d/types.ts";
import { moodAccentColor } from "./muse-accent.ts";
import type { MusePalette } from "./muse-tokens.ts";

const PARTICLE_COUNT = 8;

interface FinishPalette {
  shell: string;
  rim: string;
}

function finishPalette(palette: MusePalette, finish: MuseMaterialFinish): FinishPalette {
  switch (finish) {
    case "liquid-glass":
      return { shell: palette.glassCyan, rim: palette.glassRim };
    case "graphite":
      return { shell: palette.graphite, rim: palette.graphiteHighlight };
    case "porcelain":
    default:
      return { shell: palette.porcelain, rim: palette.porcelainShade };
  }
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function ellipse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
): void {
  ctx.beginPath();
  if (typeof ctx.ellipse === "function") ctx.ellipse(x, y, Math.abs(rx), Math.abs(ry), 0, 0, Math.PI * 2);
  else ctx.arc(x, y, Math.max(Math.abs(rx), Math.abs(ry)), 0, Math.PI * 2);
}

/** Paint one deterministic frame of the figurine onto a 2D canvas context. */
export function drawMuseFallback(
  ctx: CanvasRenderingContext2D,
  palette: MusePalette,
  frame: MusePoseFrame,
  finish: MuseMaterialFinish = "porcelain",
): void {
  const width = ctx.canvas.width;
  const height = ctx.canvas.height;
  const unit = Math.min(width, height) / 2.2;
  // Subtle horizontal parallax tied to the 360° drag-orbit so the fallback
  // reads motion the same way the WebGL path does.
  const parallax = Math.sin(frame.orbitAngle) * unit * 0.08;
  const cx = width / 2 + frame.gaze.x * unit * 0.12 + parallax;
  const cy = height * 0.55;
  const accent = moodAccentColor(frame.state, palette);
  const { shell, rim } = finishPalette(palette, finish);

  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.lineCap = "round";

  const ringScale = frame.pedestal.ringScale;
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.22 * clamp(frame.pedestal.ringGlow, 0, 1);
  ctx.lineWidth = unit * 0.16;
  ellipse(ctx, cx, cy + unit * 0.92, unit * 0.78 * ringScale, unit * 0.2 * ringScale);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.lineWidth = unit * 0.045;
  ellipse(ctx, cx, cy + unit * 0.92, unit * 0.78 * ringScale, unit * 0.2 * ringScale);
  ctx.stroke();

  const bob = cy - frame.body.bob * unit * 0.3;
  const tilt = frame.body.tilt * 0.18;
  ctx.save();
  ctx.translate(cx, bob);
  ctx.rotate(tilt);

  ctx.lineWidth = unit * 0.16;
  ctx.strokeStyle = shell;
  const armSwing = frame.arms.leftPitch * 0.7;
  ctx.beginPath();
  ctx.moveTo(-unit * 0.42, -unit * 0.05);
  ctx.lineTo(-unit * 0.52 - armSwing * unit * 0.2, unit * 0.5 - armSwing * unit * 0.6);
  ctx.moveTo(unit * 0.42, -unit * 0.05);
  ctx.lineTo(unit * 0.52 + frame.arms.rightPitch * unit * 0.14, unit * 0.5 - frame.arms.rightPitch * unit * 0.6);
  ctx.stroke();

  ctx.fillStyle = shell;
  ellipse(ctx, 0, unit * 0.18, unit * 0.44, unit * 0.58);
  ctx.fill();

  ctx.save();
  ctx.rotate(frame.head.roll * 0.35);
  ctx.translate(frame.head.yaw * unit * 0.12, -unit * 0.5 + frame.head.pitch * unit * 0.16);

  ctx.fillStyle = shell;
  ellipse(ctx, -unit * 0.42, unit * 0.02, unit * 0.14, unit * 0.2);
  ctx.fill();
  ellipse(ctx, unit * 0.42, unit * 0.02, unit * 0.14, unit * 0.2);
  ctx.fill();

  ellipse(ctx, 0, 0, unit * 0.36, unit * 0.34);
  ctx.fill();

  // Sleek dark-glass face visor with a finish-tinted rim behind the eyes.
  ctx.fillStyle = palette.visor;
  ellipse(ctx, 0, unit * 0.01, unit * 0.27, unit * 0.13);
  ctx.fill();
  ctx.lineWidth = unit * 0.028;
  ctx.strokeStyle = rim;
  ctx.stroke();

  ctx.fillStyle = palette.blush;
  ctx.globalAlpha = 0.55;
  ellipse(ctx, -unit * 0.22, unit * 0.12, unit * 0.09, unit * 0.06);
  ctx.fill();
  ellipse(ctx, unit * 0.22, unit * 0.12, unit * 0.09, unit * 0.06);
  ctx.fill();
  ctx.globalAlpha = 1;

  const openness = clamp(frame.eyes.openness, 0.06, 1.15);
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.25;
  ellipse(ctx, -unit * 0.13, unit * 0.02, unit * 0.1, unit * 0.1 * openness);
  ctx.fill();
  ellipse(ctx, unit * 0.13, unit * 0.02, unit * 0.1, unit * 0.1 * openness);
  ctx.fill();
  ctx.globalAlpha = 1;
  ellipse(ctx, -unit * 0.13, unit * 0.02, unit * 0.065, unit * 0.065 * openness);
  ctx.fill();
  ellipse(ctx, unit * 0.13, unit * 0.02, unit * 0.065, unit * 0.065 * openness);
  ctx.fill();
  ctx.restore();

  const coreRadius = unit * 0.12 * (0.8 + frame.chestCore.pulse * 0.4);
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.3 * clamp(frame.chestCore.glow, 0, 1);
  ellipse(ctx, 0, unit * 0.38, coreRadius * 1.7, unit * 0.2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ellipse(ctx, 0, unit * 0.38, coreRadius, unit * 0.12);
  ctx.fill();

  ctx.fillStyle = accent;
  ctx.globalAlpha = clamp(frame.particles.opacity, 0, 1);
  for (let index = 0; index < PARTICLE_COUNT; index += 1) {
    const angle = (index / PARTICLE_COUNT) * Math.PI * 2 + frame.particles.phase * Math.PI * 2;
    const radius = unit * (0.92 + 0.18 * Math.sin(index * 1.7));
    ellipse(
      ctx,
      Math.cos(angle) * radius,
      unit * 0.2 + Math.sin(angle) * radius * 0.5,
      unit * 0.03,
      unit * 0.03,
    );
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  ctx.restore();
  ctx.restore();
}
