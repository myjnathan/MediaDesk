/**
 * Drawing primitives for the Option A fluffy engine. Finish backdrops come only
 * from the resolved palette, and nothing here touches ctx.shadowBlur so the CPU
 * stays free on software-rendered Electron hosts.
 */
import type {
  MuseMaterialFinish,
  MusePoseFrame,
} from "../../../../../packages/core/src/muse-3d/types.ts";
import { ellipse } from "./muse-canvas-shapes.ts";
import type { MusePalette } from "./muse-tokens.ts";

const TAU = Math.PI * 2;
const AMBIENT_COUNT = 5;
export const BURST_MS = 900;

export interface BurstParticle {
  angle: number;
  speed: number;
  born: number;
  heart: boolean;
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  palette: MusePalette,
  finish: MuseMaterialFinish,
  width: number,
  height: number,
  unit: number,
): void {
  ctx.clearRect(0, 0, width, height);
  const cx = width / 2;
  const cy = height * 0.54;
  if (finish === "graphite") {
    ctx.fillStyle = palette.graphite;
    ctx.fillRect(0, 0, width, height);
    const aura = ctx.createRadialGradient(cx, cy, unit * 0.1, cx, cy, unit * 1.18);
    aura.addColorStop(0, palette.coreStrong);
    aura.addColorStop(0.55, palette.graphiteEdge);
    aura.addColorStop(1, palette.graphite);
    ctx.globalAlpha = 0.44;
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = 1;
    return;
  }
  if (finish === "liquid-glass") {
    ctx.fillStyle = palette.pedestal;
    ctx.fillRect(0, 0, width, height);
    const halo = ctx.createRadialGradient(cx, cy, unit * 0.06, cx, cy, unit * 1.05);
    halo.addColorStop(0, palette.glassCyan);
    halo.addColorStop(0.58, palette.pedestal);
    halo.addColorStop(1, palette.porcelain);
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = 1;
    return;
  }
  const glow = ctx.createRadialGradient(cx, cy * 0.96, unit * 0.06, cx, cy * 0.96, unit * 1.16);
  glow.addColorStop(0, palette.fleece);
  glow.addColorStop(0.58, palette.porcelain);
  glow.addColorStop(1, palette.porcelainShade);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
}

export function drawPedestal(
  ctx: CanvasRenderingContext2D,
  accent: string,
  width: number,
  height: number,
  unit: number,
  frame: MusePoseFrame,
): void {
  const scale = clamp(frame.pedestal.ringScale, 0.8, 1.4);
  const glow = clamp(frame.pedestal.ringGlow, 0, 1);
  const cx = width / 2;
  const cy = height * 0.57 + unit * 0.56;
  ctx.save();
  // Whisper-soft contact shadow + restrained Opal Glass halo (no harsh neon hoop).
  const shadow = ctx.createRadialGradient(cx, cy, unit * 0.04, cx, cy, unit * 0.48 * scale);
  shadow.addColorStop(0, accent);
  shadow.addColorStop(1, "transparent");
  ctx.globalAlpha = 0.07 + 0.08 * glow;
  ctx.fillStyle = shadow;
  ellipse(ctx, cx, cy, unit * 0.48 * scale, unit * 0.11 * scale);
  ctx.fill();

  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.14 + 0.18 * glow;
  ctx.lineWidth = unit * 0.014;
  ellipse(ctx, cx, cy, unit * 0.44 * scale, unit * 0.095 * scale);
  ctx.stroke();
  ctx.restore();
}

export function drawSprite(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  cx: number,
  cy: number,
  size: number,
  scaleX: number,
  scaleY: number,
  rotation: number,
  alpha: number,
): void {
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.translate(cx, cy);
  ctx.rotate(rotation);
  ctx.scale(scaleX, scaleY);
  ctx.drawImage(image, -size / 2, -size / 2, size, size);
  ctx.restore();
}

export function drawAmbient(
  ctx: CanvasRenderingContext2D,
  accent: string,
  width: number,
  height: number,
  unit: number,
  frame: MusePoseFrame,
): void {
  const opacity = clamp(frame.particles.opacity, 0, 1) * 0.42;
  if (opacity <= 0) return;
  ctx.save();
  ctx.fillStyle = accent;
  ctx.globalAlpha = opacity;
  for (let index = 0; index < AMBIENT_COUNT; index += 1) {
    const angle = (index / AMBIENT_COUNT) * TAU + frame.particles.phase * TAU;
    const radius = unit * (0.74 + 0.12 * Math.sin(index * 1.7));
    ellipse(
      ctx,
      width / 2 + Math.cos(angle) * radius,
      height * 0.56 + Math.sin(angle) * radius * 0.48,
      unit * 0.017,
      unit * 0.017,
    );
    ctx.fill();
  }
  ctx.restore();
}

export function drawBurst(
  ctx: CanvasRenderingContext2D,
  palette: MusePalette,
  accent: string,
  width: number,
  height: number,
  unit: number,
  particles: readonly BurstParticle[],
  nowMs: number,
): void {
  for (const particle of particles) {
    const progress = (nowMs - particle.born) / BURST_MS;
    if (progress < 0 || progress > 1) continue;
    const distance = unit * (0.22 + particle.speed * 0.78) * progress;
    const x = width / 2 + Math.cos(particle.angle) * distance;
    const y = height * 0.5 + Math.sin(particle.angle) * distance - unit * 0.28 * progress;
    ctx.save();
    ctx.globalAlpha = (1 - progress) * 0.88;
    ctx.fillStyle = particle.heart ? palette.rose : accent;
    const size = unit * 0.046 * (1 - progress * 0.4);
    if (particle.heart) {
      ellipse(ctx, x - size * 0.5, y, size * 0.55, size * 0.55);
      ctx.fill();
      ellipse(ctx, x + size * 0.5, y, size * 0.55, size * 0.55);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x - size, y + size * 0.25);
      ctx.lineTo(x + size, y + size * 0.25);
      ctx.lineTo(x, y + size * 1.4);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(x, y - size);
      ctx.lineTo(x + size * 0.4, y);
      ctx.lineTo(x, y + size);
      ctx.lineTo(x - size * 0.4, y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}
