// Independent offline acceptance. Run only after reviewing the renderer source.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir, rename, mkdtemp, access, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { renderLesson } from "./render-lesson.mjs";

const sha = data => createHash("sha256").update(data).digest("hex");
const dir = resolve(process.argv[2]);
const input = await readFile(join(dir, "lesson.json"), "utf8");
const pages = JSON.parse(input);
assert.equal(pages.length, 4);
const body = pages.map(p => p.caption).join("\n");
assert.ok([...body.replace(/\s/g, "")].length <= 180);
assert.equal(new Set(pages.map(p => p.title)).size, 4);
assert.equal(new Set(pages.map(p => JSON.stringify(p.layers))).size, 4);
const hash = sha(input + sha(await readFile(new URL("./render-lesson.mjs", import.meta.url))));
const bundle = join(dir, hash);
await mkdir(dir, { recursive: true });
const svgs = renderLesson(pages);
assert.equal(svgs.length, 4);
const staging = await mkdtemp(join(dir, ".check-"));
const browser = await chromium.launch({ channel: "chrome", headless: true });
const failures = [];
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1080, height: 1440 } });
  page.on("pageerror", error => failures.push(error.message));
  page.on("request", req => { if (!req.url().startsWith("file:")) failures.push(req.url()); });
  const outputs = {};
  for (const [i, svg] of svgs.entries()) {
    assert.doesNotMatch(svg, /<(?:script|foreignObject|image|use|a)\b|\bon\w+\s*=|href\s*=|url\(/i);
    const file = join(staging, i + ".svg");
    await writeFile(file, svg);
    await page.goto(pathToFileURL(file).href);
    const text = await page.evaluate(async () => {
      await document.fonts.ready;
      if (document.querySelector("parsererror")) throw Error("Invalid SVG");
      return Array.from(document.querySelectorAll("text"), el => {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.left < 0 || r.top < 0 || r.right > 1080 || r.bottom > 1440) throw Error("Clipped: " + el.textContent);
        return el.textContent;
      });
    });
    assert.ok(text.includes(pages[i].title) && text.includes(pages[i].caption));
    const png = await page.screenshot({ path: join(staging, i + ".png") });
    assert.equal(png.readUInt32BE(16), 1080);
    assert.equal(png.readUInt32BE(20), 1440);
    await page.goto(pathToFileURL(join(staging, i + ".png")).href);
    assert.deepEqual(await page.locator("img").evaluate(el => [el.naturalWidth, el.naturalHeight]), [1080, 1440]);
    outputs[i + ".svg"] = sha(svg);
    outputs[i + ".png"] = sha(png);
  }
  assert.deepEqual(failures, []);
  await writeFile(join(staging, "body.txt"), body);
  outputs["body.txt"] = sha(body);
  await writeFile(join(staging, "checks.json"), JSON.stringify({ hash, outputs, failures }, null, 2));
  const exists = await access(bundle).then(() => true, () => false);
  if (exists) {
    for (const [name, digest] of Object.entries(outputs)) assert.equal(sha(await readFile(join(bundle, name))), digest);
    console.log("Existing output reverified", bundle);
  } else {
    await rename(staging, bundle);
    console.log("Candidate for independent visual review", bundle);
  }
} finally {
  await browser.close();
  await rm(staging, { recursive: true, force: true });
}
