// Muse 3D hero scene E2E: real WebGL/canvas pixels, gaze tracking, drag-orbit
// with spring return, and live core/ring animation in the launched app.
import { waitMuseHeroSettled } from "./smoke-muse-helpers.mjs";

const STAGE = "[data-muse-stage]";
const CANVAS = "[data-muse-stage] canvas[data-muse-canvas]";

async function pixelStats(page) {
  return page.evaluate((selector) => {
    const canvas = document.querySelector(selector);
    if (!(canvas instanceof HTMLCanvasElement) || canvas.width === 0 || canvas.height === 0) {
      return { total: 0, ratio: 0, range: 0, sum: 0 };
    }
    const off = document.createElement("canvas");
    off.width = canvas.width;
    off.height = canvas.height;
    const ctx = off.getContext("2d");
    if (!ctx) return { total: 0, ratio: 0, range: 0, sum: 0 };
    ctx.drawImage(canvas, 0, 0);
    const { data } = ctx.getImageData(0, 0, off.width, off.height);
    let nonBlank = 0;
    let min = 255;
    let max = 0;
    let sum = 0;
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + 3] <= 16) continue;
      nonBlank += 1;
      const lum = (data[index] + data[index + 1] + data[index + 2]) / 3;
      if (lum < min) min = lum;
      if (lum > max) max = lum;
      sum = (sum + Math.round(lum)) % 1_000_003;
    }
    const total = data.length / 4;
    return {
      total,
      ratio: total === 0 ? 0 : nonBlank / total,
      range: max - min,
      sum,
    };
  }, CANVAS);
}

async function readNumber(page, attribute) {
  const raw = await page.getAttribute(STAGE, attribute);
  const value = Number.parseFloat(raw ?? "");
  return Number.isFinite(value) ? value : Number.NaN;
}

// The WebGL backend parses the bundled VRM/VRMA bytes asynchronously; sampling
// pixels before the first drawn frame would read an empty canvas.
async function waitMuseVrmReady(page) {
  const backend = await page.getAttribute(CANVAS, "data-muse-backend");
  if (backend === "canvas2d") return;
  await page.waitForSelector(`${CANVAS}[data-muse-vrm="ready"]`, { timeout: 15_000 });
}

export async function runMuseSceneFlow({ page, problems }) {
  await page.click("#tab-today");
  await page.waitForSelector("#panel-today:not([hidden])", { timeout: 10_000 });
  const canvas = page.locator(CANVAS);
  await canvas.waitFor({ state: "visible", timeout: 10_000 });
  await page.waitForFunction(
    (selector) => {
      const element = document.querySelector(selector);
      return Boolean(element && element.dataset.museBackend);
    },
    CANVAS,
    { timeout: 10_000 },
  );
  // Scroll the hero back into view and wait for the persistent overlay to finish
  // springing onto the Today slot before sampling pixels or sending input.
  await waitMuseHeroSettled(page);

  const backend = await canvas.getAttribute("data-muse-backend");
  if (backend !== "webgl" && backend !== "canvas2d") {
    problems.push(`Muse scene rendered no backend (data-muse-backend=${backend})`);
  }
  await waitMuseVrmReady(page);

  await page.waitForTimeout(240);
  const stats = await pixelStats(page);
  if (stats.ratio < 0.04) {
    problems.push(`Muse figurine canvas looks blank (non-blank ratio ${stats.ratio.toFixed(3)})`);
  }
  if (stats.range < 12) {
    problems.push(`Muse figurine canvas has no visible shading (luminance range ${stats.range})`);
  }

  const firstFrame = (await pixelStats(page)).sum;
  await page.waitForTimeout(280);
  const secondFrame = (await pixelStats(page)).sum;
  if (firstFrame === secondFrame) {
    problems.push("Muse figurine frame is static: blink/core/ring animation is not running");
  }

  await page.waitForFunction(
    (selector) => {
      const rect = document.querySelector(selector)?.getBoundingClientRect();
      return Boolean(rect && rect.width >= 80 && rect.height >= 80);
    },
    CANVAS,
    { timeout: 10_000 },
  );
  const box = await canvas.boundingBox();
  if (!box || box.width < 80 || box.height < 80) {
    problems.push(`Muse figurine canvas has no usable bounding box (${JSON.stringify(box)})`);
    return { museScene: { backend, ratio: stats.ratio } };
  }

  const viewport = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const left = Math.max(0, box.x);
  const top = Math.max(0, box.y);
  const right = Math.min(viewport.w, box.x + box.width);
  const bottom = Math.min(viewport.h, box.y + box.height);
  const inset = Math.min(6, (right - left) / 4);
  const midY = (top + bottom) / 2;
  const centerX = (left + right) / 2;
  const dragToX = Math.min(right - inset, centerX + box.width * 0.35);

  await page.mouse.move(left + inset, midY);
  await page.waitForTimeout(220);
  const gazeLeft = await readNumber(page, "data-muse-gaze-x");
  await page.mouse.move(right - inset, midY);
  await page.waitForTimeout(220);
  const gazeRight = await readNumber(page, "data-muse-gaze-x");
  if (!(gazeLeft < -0.25 && gazeRight > 0.25)) {
    problems.push(`Muse gaze did not track the pointer (left ${gazeLeft}, right ${gazeRight})`);
  }

  await page.mouse.move(centerX, midY);
  await page.mouse.down();
  await page.mouse.move(dragToX, midY, { steps: 12 });
  await page.waitForTimeout(140);
  const orbitDuringDrag = Math.abs(await readNumber(page, "data-muse-orbit"));
  await page.mouse.up();
  await page.waitForTimeout(720);
  const orbitAfterRelease = Math.abs(await readNumber(page, "data-muse-orbit"));
  if (!(orbitDuringDrag > 0.15)) {
    console.log(
      `Muse drag-orbit diagnostic: canvas ${JSON.stringify(box)} visible ` +
        `[${left.toFixed(1)},${top.toFixed(1)}]-[${right.toFixed(1)},${bottom.toFixed(1)}] ` +
        `viewport ${viewport.w}x${viewport.h} drag ${centerX.toFixed(1)},${midY.toFixed(1)} ` +
        `-> ${dragToX.toFixed(1)},${midY.toFixed(1)}`,
    );
    problems.push(`Muse drag-orbit did not rotate (|orbit| ${orbitDuringDrag})`);
  }
  if (!(orbitAfterRelease < orbitDuringDrag)) {
    problems.push(
      `Muse orbit did not spring back (during ${orbitDuringDrag}, after ${orbitAfterRelease})`,
    );
  }

  const core = await readNumber(page, "data-muse-core");
  const ring = await readNumber(page, "data-muse-ring");
  if (!(core > 0 && core <= 1.2)) problems.push(`Muse chest core glow is out of range (${core})`);
  if (!(ring >= 0.8 && ring <= 1.4)) problems.push(`Muse pedestal ring scale is out of range (${ring})`);

  console.log(
    `Muse 3D scene: ${backend} backend, non-blank ${(stats.ratio * 100).toFixed(1)}%, ` +
      `orbit ${orbitDuringDrag.toFixed(2)}→${orbitAfterRelease.toFixed(2)} on release`,
  );

  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });

  return {
    museScene: {
      backend,
      ratio: Number(stats.ratio.toFixed(3)),
      orbitDuringDrag: Number(orbitDuringDrag.toFixed(2)),
      orbitAfterRelease: Number(orbitAfterRelease.toFixed(2)),
    },
  };
}
