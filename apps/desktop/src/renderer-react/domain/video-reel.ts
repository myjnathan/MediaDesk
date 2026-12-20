export type VideoAspectId = "9:16" | "3:4" | "16:9";

export interface VideoReelSpec {
  aspect: VideoAspectId;
  width: number;
  height: number;
  fps: number;
  secondsPerSlide: number;
  fadeMs: number;
  zoomRange: number;
  bitrate: number;
}

export const VIDEO_REEL_SPECS: Record<VideoAspectId, VideoReelSpec> = {
  "9:16": {
    aspect: "9:16",
    width: 720,
    height: 1280,
    fps: 24,
    secondsPerSlide: 1.6,
    fadeMs: 280,
    zoomRange: 0.06,
    bitrate: 2_500_000,
  },
  "3:4": {
    aspect: "3:4",
    width: 720,
    height: 960,
    fps: 24,
    secondsPerSlide: 1.6,
    fadeMs: 280,
    zoomRange: 0.06,
    bitrate: 2_200_000,
  },
  "16:9": {
    aspect: "16:9",
    width: 1280,
    height: 720,
    fps: 24,
    secondsPerSlide: 1.6,
    fadeMs: 280,
    zoomRange: 0.06,
    bitrate: 2_500_000,
  },
};

export interface VideoReelResult {
  blob: Blob;
  blobUrl: string;
  mimeType: string;
  bytes: number;
  width: number;
  height: number;
  durationMs: number;
  slideCount: number;
}

export interface SlideFrameState {
  slideIndex: number;
  nextIndex: number | null;
  fadeAlpha: number;
  scale: number;
}

const MIME_CANDIDATES = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"] as const;

export function resolveVideoMimeType(isSupported?: (mime: string) => boolean): string {
  const check =
    isSupported ??
    ((mime: string) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(mime));
  for (const mime of MIME_CANDIDATES) {
    if (check(mime)) return mime;
  }
  return "video/webm";
}

export function computeSlideFrame(
  elapsedMs: number,
  slideCount: number,
  spec: VideoReelSpec,
): SlideFrameState {
  const slideDurationMs = spec.secondsPerSlide * 1000;
  if (!Number.isFinite(slideDurationMs) || slideDurationMs <= 0) {
    throw new Error("每页停留时间无效。");
  }
  if (!Number.isFinite(spec.fadeMs) || spec.fadeMs < 0) {
    throw new Error("转场时长无效。");
  }
  if (!Number.isFinite(spec.zoomRange)) {
    throw new Error("缩放范围无效。");
  }
  if (!Number.isInteger(slideCount) || slideCount < 1) {
    throw new Error("至少需要 1 张草稿卡片。");
  }
  if (!Number.isFinite(elapsedMs)) {
    throw new Error("时间轴位置无效。");
  }
  const safeElapsed = Math.max(0, elapsedMs);
  const slideIndex = Math.min(slideCount - 1, Math.floor(safeElapsed / slideDurationMs));
  const slideStartMs = slideIndex * slideDurationMs;
  const slideElapsedMs = safeElapsed - slideStartMs;
  const progress = Math.min(1, Math.max(0, slideElapsedMs / slideDurationMs));
  const scale = 1 + progress * spec.zoomRange;
  const fadeMs = Math.min(spec.fadeMs, slideDurationMs);
  const remainingMs = slideDurationMs - slideElapsedMs;
  if (fadeMs > 0 && remainingMs < fadeMs && slideIndex + 1 < slideCount) {
    const fadeAlpha = Math.min(1, Math.max(0, 1 - remainingMs / fadeMs));
    return { slideIndex, nextIndex: slideIndex + 1, fadeAlpha, scale };
  }
  return { slideIndex, nextIndex: null, fadeAlpha: 0, scale };
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

function drawSlide(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  scale: number,
  alpha: number,
  spec: VideoReelSpec,
): void {
  if (image.width === 0 || image.height === 0) return;
  const fit = Math.min(spec.width / image.width, spec.height / image.height);
  const zoom = Math.min(1, scale / (1 + spec.zoomRange));
  const drawWidth = image.width * fit * zoom;
  const drawHeight = image.height * fit * zoom;
  const x = (spec.width - drawWidth) / 2;
  const y = (spec.height - drawHeight) / 2;
  ctx.globalAlpha = alpha;
  ctx.drawImage(image, x, y, drawWidth, drawHeight);
  ctx.globalAlpha = 1;
}

function drawFrame(
  ctx: CanvasRenderingContext2D,
  images: HTMLImageElement[],
  elapsedMs: number,
  spec: VideoReelSpec,
): void {
  const frame = computeSlideFrame(elapsedMs, images.length, spec);
  // Full-bleed background sampled from the card margin, independent of the shell theme.
  ctx.drawImage(images[0]!, 0, 0, 1, 1, 0, 0, spec.width, spec.height);
  const current = images[frame.slideIndex];
  if (current) drawSlide(ctx, current, frame.scale, 1, spec);
  if (frame.nextIndex !== null) {
    const next = images[frame.nextIndex];
    if (next) drawSlide(ctx, next, 1, frame.fadeAlpha, spec);
  }
}

export async function renderCardsToVideoReel(
  pngDataUrls: readonly string[],
  aspect: VideoAspectId,
  onProgress?: (ratio: number) => void,
  secondsPerSlide = VIDEO_REEL_SPECS[aspect].secondsPerSlide,
): Promise<VideoReelResult> {
  if (pngDataUrls.length === 0) {
    throw new Error("请先生成至少 1 张草稿卡片");
  }
  if (typeof MediaRecorder === "undefined") {
    throw new Error("当前环境不支持 MediaRecorder 视频录制");
  }
  const slideDurationMs = secondsPerSlide * 1000;
  if (!Number.isFinite(slideDurationMs) || slideDurationMs <= 0) {
    throw new Error("每页停留时间无效。");
  }
  const totalDurationMs = slideDurationMs * pngDataUrls.length;
  if (!Number.isFinite(totalDurationMs)) {
    throw new Error("视频总时长超出限制。");
  }
  const spec = { ...VIDEO_REEL_SPECS[aspect], secondsPerSlide };
  const images = await Promise.all(pngDataUrls.map((src) => loadImage(src)));
  const canvas = document.createElement("canvas");
  canvas.width = spec.width;
  canvas.height = spec.height;
  const ctx = canvas.getContext("2d");
  if (ctx === null) {
    throw new Error("当前环境不支持 Canvas 绘制");
  }
  const stream = canvas.captureStream(spec.fps);
  const mimeType = resolveVideoMimeType();
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: spec.bitrate });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });
  const frameIntervalMs = 1000 / spec.fps;

  recorder.start();
  const startedAt = performance.now();
  await new Promise<void>((resolve) => {
    const tick = () => {
      const elapsed = performance.now() - startedAt;
      drawFrame(ctx, images, elapsed, spec);
      onProgress?.(Math.min(1, elapsed / totalDurationMs));
      if (elapsed >= totalDurationMs) {
        resolve();
        return;
      }
      setTimeout(tick, frameIntervalMs);
    };
    tick();
  });
  recorder.stop();
  await stopped;
  for (const track of stream.getTracks()) track.stop();

  const blob = new Blob(chunks, { type: mimeType });
  if (blob.size <= 0) {
    throw new Error("视频合成失败：未生成任何数据");
  }
  onProgress?.(1);
  return {
    blob, blobUrl: URL.createObjectURL(blob),
    mimeType,
    bytes: blob.size,
    width: spec.width,
    height: spec.height,
    durationMs: Math.round(totalDurationMs),
    slideCount: images.length,
  };
}
