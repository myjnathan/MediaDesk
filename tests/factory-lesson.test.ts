import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Use the same dependency-free module as the offline candidate.
const moduleUrl = new URL("../scripts/factory/render-lesson.mjs", import.meta.url);
const lesson = async () => (await import(moduleUrl.href)).renderLesson;
function sample() {
  return Array.from({ length: 4 }, (_, i) => ({
    title: "画面练习" + i, caption: "转动相机，寻找不同的线条。" + i,
    layers: [
      ["r", "#FFFFFF", 0, 0, 1000, 1000],
      ["c", "#CA8976", 100 + i, 100, 80],
      ["r", "#663300", 0, 550, 1000, 450],
      ["p", "#334455", 0, 0, 500, 320, 0, 960],
      ["l", "#545454", 10, 10, 600, 400, 5, 12],
      ["l", "#123456", 0, 0, 1000, 1000, 2, 0],
    ],
  }));
}
test("F-01 renderer accepts new geometry without a known topic, returns four standalone images", async () => {
  const render = await lesson();
  const pages = sample();
  const images = render(pages);
  assert.equal(new Set(images).size, 4);
  for (const [i, image] of images.entries()) {
    assert.ok(image.includes(pages[i].caption));
    assert.match(image, /xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    assert.doesNotMatch(image, /<script|<foreignObject|href=|onload=/i);
  }
  assert.deepEqual(render(pages), images);
  const source = await readFile(moduleUrl, "utf8");
  assert.doesNotMatch(source, /三分构图|对角线构图/);
});
test("F-01 malformed geometry, invalid page counts and overlong instructions fail closed", async () => {
  const render = await lesson();
  assert.throws(() => render(sample().slice(1)));
  const pages = sample();
  pages[1].caption = "长".repeat(181);
  assert.throws(() => render(pages));
  for (const bad of [["script", "#000000"], ["r", "url(test)", 0, 0, 10, 10],
    ["c", "#123456", 0, 0, 50], ["l", "#123456", NaN, 400, 500, 500, 2, 0]]) {
    const input = sample();
    input[1].layers.push(bad);
    assert.throws(() => render(input));
  }
});
test("F-01 rejects hidden, degenerate, duplicated or computationally excessive scenes", async () => {
  const render = await lesson();
  for (const bad of [
    ["r", "#000000", 0, 0, 1000, 1000],
    ["l", "#123456", 5, 5, 5, 5, 2, 0],
    ["l", "#123456", 0, 5, 5, 5, 2, 0.00001],
    ["p", "#123456", 0, 0, 10, 10, 50, 50],
    ["p", "#123456", ...Array(80).fill(1)],
  ]) {
    const pages = sample();
    pages[1].layers.push(bad);
    assert.throws(() => render(pages));
  }
  const repeated = sample();
  repeated[1].layers = JSON.parse(JSON.stringify(repeated[0].layers).toLowerCase());
  assert.throws(() => render(repeated));
  const blank = sample();
  for (const layer of blank[1].layers) layer[1] = "#FFFFFF";
  assert.throws(() => render(blank));
});

test("long Chinese captions break at the clause and stay accessible",async()=>{
  const pages=sample();
  pages[0].caption="先找到窗户的边缘，再让人物走到光线里。";
  const cover=(await lesson())(pages)[0];
  assert.doesNotMatch(cover,/VISUAL LESSON/);
  assert.match(cover,/边缘，<\/tspan><tspan[^>]+>再让/);
  assert.ok(cover.includes(pages[0].caption));
});
