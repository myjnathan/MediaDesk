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

test("renderCardsToVideoReel rejects empty card input", async () => {
  await assert.rejects(renderCardsToVideoReel([], "9:16"), /至少 1 张草稿卡片/);
});

test("renderCardsToVideoReel requires MediaRecorder support", async () => {
  await assert.rejects(
    renderCardsToVideoReel(["data:image/png;base64,AAAA"], "16:9"),
    /不支持 MediaRecorder/,
  );
});
