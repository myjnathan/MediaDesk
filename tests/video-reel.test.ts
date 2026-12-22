import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { renderCardSvg } from "../apps/desktop/src/renderer-react/ui/card-svg.ts";
import type { BilingualCard } from "../apps/desktop/src/shared/bilingual.ts";

const STAGE = new URL("../apps/desktop/src/renderer-react/ui/VideoStage.tsx", import.meta.url);
const DEMO_CARD: BilingualCard = {
  id: "c1",
  title: "留白构图入门",
  caption: "缩小主体留出大块素底，让视线锁定焦点。",
  locked: false,
  layers: [
    ["r", "#EFECE4", 0, 0, 1000, 1000],
    ["r", "#C7D2D6", 0, 780, 1000, 220],
    ["l", "#9AAAB0", 0, 780, 1000, 780, 3, 0],
  ],
};

test("clean-slate card renderer emits a complete 1080x1440 editable SVG card", () => {
  const svg = renderCardSvg(DEMO_CARD, 0, 4);
  assert.match(svg, /^<svg\b/);
  assert.match(svg, /viewBox="0 0 1080 1440"/);
  assert.match(svg, /width="1080"/);
  assert.match(svg, /height="1440"/);
  assert.ok(svg.includes("留白构图入门"));
  assert.ok(svg.includes("缩小主体留出大块素底，让视线锁定焦点。"));
  assert.match(svg, />01<\/tspan>/);
  assert.ok(svg.includes(" / 04"));
  assert.ok(svg.includes("<rect"));
});

test("clean-slate card renderer escapes untrusted title and caption text", () => {
  const svg = renderCardSvg({
    ...DEMO_CARD,
    title: 'A <script>alert("x")</script>',
    caption: "B & C > D",
  }, 1, 4);
  assert.equal(svg.includes("<script>"), false);
  assert.ok(svg.includes("&lt;script&gt;"));
  assert.ok(svg.includes("&amp;"));
  assert.ok(svg.includes("&gt;"));
  assert.match(svg, />02<\/tspan>/);
  assert.ok(svg.includes(" / 04"));
});

test("clean-slate video stage wires the 3:4 backend render, mask and mute controls", async () => {
  const stage = await fs.promises.readFile(STAGE, "utf8");
  for (const token of [
    "bilingual-video-read", "video/mp4",
    "静音预览", "取消静音", "平台遮罩", "隐藏遮罩", "生成视频",
    "aria-pressed={muted}", "aria-pressed={mask}", "安全区",
    "meta.width", "meta.height", "fps", "帧",
  ]) {
    assert.ok(stage.includes(token), `VideoStage missing ${token}`);
  }
  assert.match(stage, /\[docId, revision\]/);
  assert.match(stage, /URL\.revokeObjectURL/);
  assert.match(stage, /if \(!stored\)/);
  const store = await fs.promises.readFile(
    new URL("../apps/desktop/src/renderer-react/state/app-store.ts", import.meta.url), "utf8");
  assert.match(store, /renderCardFrames\(doc\.xhs\.cards\)/);
  assert.match(store, /op: "bilingual-video-render"/);
  assert.match(store, /revision: doc\.xhs\.revision/);
  assert.match(store, /seconds/);
});
