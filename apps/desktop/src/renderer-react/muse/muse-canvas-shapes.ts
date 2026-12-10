/** Shared Canvas2D brushes for the fluffy cloud-lamb fallback. */
import type { MuseMaterialFinish } from "../../../../../packages/core/src/muse-3d/types.ts";
import type { MusePalette } from "./muse-tokens.ts";

const TAU = Math.PI * 2;

interface FinishPalette {
  shell: string;
  face: string;
  rim: string;
}

export function finishPalette(palette: MusePalette, finish: MuseMaterialFinish): FinishPalette {
  switch (finish) {
    case "liquid-glass":
      return { shell: palette.glassCyan, face: palette.glassCyan, rim: palette.glassRim };
    case "graphite":
      return { shell: palette.graphite, face: palette.graphiteEdge, rim: palette.graphiteHighlight };
    case "porcelain":
    default:
      return { shell: palette.fleece, face: palette.fleece, rim: palette.fleeceShade };
  }
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function ellipse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
): void {
  ctx.beginPath();
  if (typeof ctx.ellipse === "function") {
    ctx.ellipse(x, y, Math.abs(rx), Math.abs(ry), 0, 0, TAU);
  } else {
    ctx.arc(x, y, Math.max(Math.abs(rx), Math.abs(ry)), 0, TAU);
  }
}

export function drawEar(
  ctx: CanvasRenderingContext2D,
  side: 1 | -1,
  unit: number,
  shell: string,
  earInner: string,
): void {
  ctx.save();
  ctx.translate(side * unit * 0.38, -unit * 0.02);
  ctx.rotate(-side * 0.62);
  ctx.fillStyle = shell;
  ellipse(ctx, 0, unit * 0.13, unit * 0.1, unit * 0.2);
  ctx.fill();
  ctx.fillStyle = earInner;
  ellipse(ctx, 0, unit * 0.12, unit * 0.05, unit * 0.13);
  ctx.fill();
  ctx.restore();
}

export function drawEye(
  ctx: CanvasRenderingContext2D,
  side: 1 | -1,
  unit: number,
  palette: MusePalette,
  openness: number,
  happy: boolean,
): void {
  const x = side * unit * 0.105;
  const y = -unit * 0.01;
  if (happy) {
    ctx.strokeStyle = palette.eyeIris;
    ctx.lineWidth = unit * 0.018;
    ctx.beginPath();
    ctx.moveTo(x - unit * 0.05, y);
    ctx.arc(x, y, unit * 0.05, Math.PI, TAU);
    ctx.stroke();
    return;
  }
  const ry = unit * 0.062 * clamp(openness, 0.05, 1.15);
  ctx.fillStyle = palette.eyeIris;
  ellipse(ctx, x, y, unit * 0.05, ry);
  ctx.fill();
  ctx.fillStyle = palette.visor;
  ellipse(ctx, x, y + unit * 0.004, unit * 0.026, Math.max(unit * 0.008, ry * 0.55));
  ctx.fill();
  ctx.fillStyle = palette.porcelain;
  ellipse(ctx, x - unit * 0.016, y - unit * 0.02, unit * 0.014, unit * 0.014);
  ctx.fill();
  ellipse(ctx, x + unit * 0.012, y + unit * 0.018, unit * 0.007, unit * 0.007);
  ctx.fill();
}

export function drawStar(
  ctx: CanvasRenderingContext2D,
  unit: number,
  accent: string,
  spin: number,
): void {
  ctx.save();
  ctx.translate(0, -unit * 0.98);
  ctx.rotate(spin);
  ctx.beginPath();
  for (let point = 0; point < 10; point += 1) {
    const angle = -Math.PI / 2 + (point * Math.PI) / 5;
    const radius = unit * (point % 2 === 0 ? 0.1 : 0.044);
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (point === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.restore();
}
