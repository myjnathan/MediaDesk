import assert from "node:assert/strict";
import test from "node:test";
import {
  VIDEO_REEL_SPECS,
  computeSlideFrame,
  renderCardsToVideoReel,
  resolveVideoMimeType,
} from "../apps/desktop/src/renderer-react/domain/video-reel.ts";

test("resolveVideoMimeType prefers vp9, then vp8, then plain webm", () => {
  assert.equal(resolveVideoMimeType(() => true), "video/webm;codecs=vp9");
  assert.equal(
    resolveVideoMimeType((mime) => mime === "video/webm;codecs=vp8"),
    "video/webm;codecs=vp8",
  );
  assert.equal(resolveVideoMimeType((mime) => mime === "video/webm"), "video/webm");
  assert.equal(resolveVideoMimeType(() => false), "video/webm");
});

test("VIDEO_REEL_SPECS keeps the agreed dimensions per aspect", () => {
  assert.deepEqual(Object.keys(VIDEO_REEL_SPECS), ["9:16", "3:4", "16:9"]);
  assert.equal(VIDEO_REEL_SPECS["9:16"].width, 720);
  assert.equal(VIDEO_REEL_SPECS["9:16"].height, 1280);
  assert.equal(VIDEO_REEL_SPECS["3:4"].width, 720);
  assert.equal(VIDEO_REEL_SPECS["3:4"].height, 960);
  assert.equal(VIDEO_REEL_SPECS["16:9"].width, 1280);
  assert.equal(VIDEO_REEL_SPECS["16:9"].height, 720);
  assert.equal(VIDEO_REEL_SPECS["16:9"].fps, 24);
});

test("computeSlideFrame zooms inside a slide and clamps at the last slide", () => {
  const spec = VIDEO_REEL_SPECS["9:16"];
  const slideMs = spec.secondsPerSlide * 1000;

  const start = computeSlideFrame(0, 3, spec);
  assert.equal(start.slideIndex, 0);
  assert.equal(start.nextIndex, null);
  assert.equal(start.fadeAlpha, 0);
  assert.equal(start.scale, 1);

  const mid = computeSlideFrame(slideMs / 2, 3, spec);
  assert.equal(mid.slideIndex, 0);
  assert.ok(Math.abs(mid.scale - (1 + 0.5 * spec.zoomRange)) < 1e-9);

  const pastEnd = computeSlideFrame(slideMs * 10, 3, spec);
  assert.equal(pastEnd.slideIndex, 2);
  assert.equal(pastEnd.nextIndex, null);
  assert.equal(pastEnd.fadeAlpha, 0);
});

test("computeSlideFrame crossfades toward the next slide near a boundary", () => {
  const spec = VIDEO_REEL_SPECS["3:4"];
  const slideMs = spec.secondsPerSlide * 1000;

  const fading = computeSlideFrame(slideMs - spec.fadeMs / 2, 4, spec);
  assert.equal(fading.slideIndex, 0);
  assert.equal(fading.nextIndex, 1);
  assert.ok(Math.abs(fading.fadeAlpha - 0.5) < 1e-9);

  const boundary = computeSlideFrame(slideMs, 4, spec);
  assert.equal(boundary.slideIndex, 1);
  assert.equal(boundary.fadeAlpha, 0);
});

test("B01-01: computeSlideFrame stays aligned at exact transition boundaries", () => {
  const spec = VIDEO_REEL_SPECS["9:16"];
  const slideMs = spec.secondsPerSlide * 1000;
  const totalMs = slideMs * 4;

  assert.deepEqual(computeSlideFrame(0, 4, spec), {
    slideIndex: 0,
    nextIndex: null,
    fadeAlpha: 0,
    scale: 1,
  });

  const mid = computeSlideFrame(slideMs / 2, 4, spec);
  assert.equal(mid.slideIndex, 0);
  assert.equal(mid.nextIndex, null);
  assert.ok(Math.abs(mid.scale - (1 + spec.zoomRange / 2)) < 1e-9);

  const fadeStart = computeSlideFrame(slideMs - spec.fadeMs, 4, spec);
  assert.equal(fadeStart.slideIndex, 0);
  assert.equal(fadeStart.nextIndex, null);
  assert.equal(fadeStart.fadeAlpha, 0);

  const midFade = computeSlideFrame(slideMs - spec.fadeMs / 2, 4, spec);
  assert.equal(midFade.slideIndex, 0);
  assert.equal(midFade.nextIndex, 1);
  assert.ok(Math.abs(midFade.fadeAlpha - 0.5) < 1e-9);

  const boundary = computeSlideFrame(slideMs, 4, spec);
  assert.equal(boundary.slideIndex, 1);
  assert.equal(boundary.nextIndex, null);
  assert.equal(boundary.fadeAlpha, 0);
  assert.equal(boundary.scale, 1);

  const lastEnd = computeSlideFrame(totalMs, 4, spec);
  assert.equal(lastEnd.slideIndex, 3);
  assert.equal(lastEnd.nextIndex, null);
  assert.equal(lastEnd.fadeAlpha, 0);
  assert.ok(Math.abs(lastEnd.scale - (1 + spec.zoomRange)) < 1e-9);

  assert.deepEqual(computeSlideFrame(totalMs * 5, 4, spec), lastEnd);
});

test("B01-01: computeSlideFrame progresses monotonically across a 4-slide reel", () => {
  const spec = VIDEO_REEL_SPECS["3:4"];
  const slideMs = spec.secondsPerSlide * 1000;
  const count = 4;
  const totalMs = slideMs * count;
  const frameMs = 1000 / spec.fps;
  const visited = new Set<number>();
  let previous = -1;

  for (let frame = 0; frame <= Math.ceil(totalMs / frameMs); frame += 1) {
    const timeMs = Math.min(totalMs, frame * frameMs);
    const state = computeSlideFrame(timeMs, count, spec);
    assert.ok(Number.isInteger(state.slideIndex));
    assert.ok(state.slideIndex >= 0 && state.slideIndex < count);
    assert.ok(state.slideIndex >= previous);
    if (state.nextIndex === null) {
      assert.equal(state.fadeAlpha, 0);
    } else {
      assert.equal(state.nextIndex, state.slideIndex + 1);
      assert.ok(state.nextIndex < count);
      assert.ok(state.fadeAlpha > 0 && state.fadeAlpha <= 1);
    }
    assert.ok(state.scale >= 1 - 1e-9);
    assert.ok(state.scale <= 1 + spec.zoomRange + 1e-9);
    visited.add(state.slideIndex);
    previous = state.slideIndex;
  }

  assert.deepEqual([...visited].sort(), [0, 1, 2, 3]);
});

test("B01-04: computeSlideFrame fails closed or clamps on invalid inputs", () => {
  const spec = VIDEO_REEL_SPECS["9:16"];
  const slideMs = spec.secondsPerSlide * 1000;

  assert.throws(() => computeSlideFrame(0, 0, spec), /至少需要 1 张草稿卡片/);
  assert.throws(() => computeSlideFrame(0, -2, spec), /至少需要 1 张草稿卡片/);
  assert.throws(() => computeSlideFrame(0, 2.5, spec), /至少需要 1 张草稿卡片/);
  assert.throws(() => computeSlideFrame(0, Number.NaN, spec), /至少需要 1 张草稿卡片/);

  assert.throws(() => computeSlideFrame(Number.NaN, 4, spec), /时间轴位置无效/);
  assert.throws(() => computeSlideFrame(Number.POSITIVE_INFINITY, 4, spec), /时间轴位置无效/);
  assert.throws(() => computeSlideFrame(Number.NEGATIVE_INFINITY, 4, spec), /时间轴位置无效/);
  assert.deepEqual(computeSlideFrame(-200, 4, spec), computeSlideFrame(0, 4, spec));

  for (const secondsPerSlide of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_VALUE]) {
    assert.throws(
      () => computeSlideFrame(0, 4, { ...spec, secondsPerSlide }),
      /每页停留时间无效/,
    );
  }
  assert.throws(() => computeSlideFrame(0, 4, { ...spec, fadeMs: -1 }), /转场时长无效/);
  assert.throws(() => computeSlideFrame(0, 4, { ...spec, fadeMs: Number.NaN }), /转场时长无效/);
  assert.throws(() => computeSlideFrame(0, 4, { ...spec, zoomRange: Number.NaN }), /缩放范围无效/);

  const wideFade = computeSlideFrame(0, 4, { ...spec, fadeMs: slideMs * 2 });
  assert.equal(wideFade.nextIndex, null);
  assert.equal(wideFade.fadeAlpha, 0);

  const noFade = computeSlideFrame(slideMs - 1, 4, { ...spec, fadeMs: 0 });
  assert.equal(noFade.nextIndex, null);
  assert.equal(noFade.fadeAlpha, 0);
});

test("renderCardsToVideoReel rejects empty card input", async () => {
  await assert.rejects(renderCardsToVideoReel([], "9:16"), /至少 1 张草稿卡片/);
});

test("renderCardsToVideoReel requires MediaRecorder support", async () => {
  await assert.rejects(
    renderCardsToVideoReel(["data:image/png;base64,AAAA"], "16:9"),
    /不支持 MediaRecorder/,
  );
});
