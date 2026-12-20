import { readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createHash } from "node:crypto";
const read = path => readFile(path, "utf8");
const template = await read(new URL("./lesson.html", import.meta.url));
const source = await read(new URL("./render-lesson.mjs", import.meta.url));
const renderer = source.replace(/export\s+function renderLesson/, "function renderLesson");
const samples = [];
for (const folder of process.argv.slice(3)) {
  const checkpoint = JSON.parse(await read(join(folder, "checkpoint.json")));
  const raw = await read(join(folder, "lesson.json"));
  const goal = (await read(join(folder, "goal.txt"))).trim();
  const contract = await read(new URL("./scene-contract.txt", import.meta.url));
  assert.equal(checkpoint.version, createHash("sha256").update(goal + contract + source).digest("hex"));
  const last = checkpoint.events.at(-1);
  assert.equal(last.stage, "candidate");
  assert.equal(last.sha, createHash("sha256").update(raw).digest("hex"));
  samples.push({ goal, pages: JSON.parse(raw) });
}
assert.ok(samples.length);
const file = resolve(process.argv[2]);
const html = template.replace("/* RENDERER */", () => renderer)
  .replace("/* DATA */", () => JSON.stringify(samples).replaceAll("<", "\\u003c"));
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const errors = [];
  await writeFile(file + ".candidate.html", html);
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ offline: true, viewport: { width, height: 1100 } });
    page.setDefaultTimeout(5000);
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", r => { if (/^https?:/.test(r.url())) errors.push(r.url()); });
    await page.goto(pathToFileURL(file + ".candidate.html").href);
    for (const [i, item] of samples.entries()) {
      await page.fill("textarea", item.goal);
      await page.click("form button");
      assert.equal(await page.locator("img").count(), 4);
      await page.evaluate(() => Promise.all(Array.from(document.images, im => im.decode())));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.equal(await page.locator("p").innerText(), item.pages.map(x => x.caption).join("\n"));
      if (width === 1440) await page.screenshot({ path: file + "." + i + ".png", fullPage: true });
      const download = page.waitForEvent("download");
      await page.locator("figure a").first().click();
      assert.equal(await (await download).failure(), null);
    }
    await page.fill("textarea", "unsupported");
    await page.click("form button");
    assert.equal(await page.locator("img").count(), 0);
    assert.match(await page.locator("output").innerText(), /未找到/);
    await page.close();
  }
  assert.deepEqual(errors, []);
  const { rename } = await import("node:fs/promises");
  await rename(file + ".candidate.html", file);
  console.log("Offline preview verified", file);
} finally { await browser.close(); }
