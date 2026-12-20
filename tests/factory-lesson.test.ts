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

function extractCaptionLines(svg: string): string[] {
  return [...svg.matchAll(/<tspan x="\d+" dy="\d+">([^<]*)<\/tspan>/g)].map((m) => m[1]);
}

test("Chinese line breaker preserves dates, units, quotes, and early semantic pauses", async () => {
  const render = await lesson();
  const cases = [
    {
      name: "short sentence with comma stays single line",
      caption: "雨停后，背对太阳看向远处的水滴。",
      check: (lines: string[]) => assert.deepEqual(lines, ["雨停后，背对太阳看向远处的水滴。"]),
    },
    {
      name: "date 12月24日 is never split across lines",
      caption: "晚上用手机拍下12月24日满月变化的样子。",
      check: (lines: string[]) => {
        assert.equal(lines.length, 2);
        assert.ok(lines.some((line) => line.includes("12月24日")), `split date: ${JSON.stringify(lines)}`);
      },
    },
    {
      name: "quoted phrase breaks cleanly after colon",
      caption: "记住：“先折射再反射最后出来”这三步。",
      check: (lines: string[]) => {
        assert.equal(lines.length, 2);
        assert.equal(lines[0], "记住：", `expected break after colon, got ${JSON.stringify(lines)}`);
        assert.equal(lines[1], "“先折射再反射最后出来”这三步。");
      },
    },
    {
      name: "mixed ASCII/unit 360px and 4张 stay intact",
      caption: "在手机360px宽度下检查这4张图是否好读。",
      check: (lines: string[]) => {
        assert.equal(lines.length, 2);
        assert.ok(lines.some((line) => line.includes("360px")), `split 360px: ${JSON.stringify(lines)}`);
        assert.ok(lines.some((line) => line.includes("4张")), `split 4张: ${JSON.stringify(lines)}`);
      },
    },
    {
      name: "early comma at index 3 is preferred over mid-word tear",
      caption: "雨停后，背对太阳看向远处的水滴折射光线。",
      check: (lines: string[]) => {
        assert.equal(lines.length, 2);
        assert.equal(lines[0], "雨停后，", `expected break after early comma, got ${JSON.stringify(lines)}`);
        assert.equal(lines[1], "背对太阳看向远处的水滴折射光线。");
      },
    },
    {
      name: "number+unit 42度 and 180字 stay intact",
      caption: "大约42度左右才能看到清楚的七色光带。",
      check: (lines: string[]) => {
        assert.equal(lines.length, 2);
        assert.ok(lines.some((line) => line.includes("42度")), `split 42度: ${JSON.stringify(lines)}`);
      },
    },
    {
      name: "23-char caption avoids dangling trailing conjunction 和",
      caption: "用23个字来测试中文标题和正文的自然断行效果。",
      check: (lines: string[]) => {
        assert.equal(lines.length, 2);
        assert.ok(!/[和的]$/.test(lines[0]), `dangling function word: ${JSON.stringify(lines)}`);
      },
    },
  ];

  for (const unit of ["30分钟", "10厘米", "15毫米", "10小时", "5公里", "2千克"]) {
    cases.push({
      name: "compound unit " + unit,
      caption: "本次测量结果大约" + unit + "请与上次数据比较",
      check: (lines: string[]) => assert.ok(lines.some(line => line.includes(unit)), JSON.stringify(lines)),
    });
  }

  for (const tc of cases) {
    const pages = sample();
    pages[1].caption = tc.caption;
    const svg = render(pages)[1];
    const lines = extractCaptionLines(svg);
    assert.equal(lines.join(""), tc.caption, `${tc.name}: lossless text required`);
    assert.ok(svg.includes(`<desc>${tc.caption}</desc>`), `${tc.name}: accessible desc preserved`);
    assert.ok(!/^[，。、；：！？）》】」』”’]/.test(lines[1] ?? ""), `${tc.name}: no closing punct at line start`);
    assert.ok(!/[（《【「『“‘]$/.test(lines[0] ?? ""), `${tc.name}: no opening quote at line end`);
    tc.check(lines);
  }
});
