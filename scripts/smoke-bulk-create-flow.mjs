// CSV-driven bulk card E2E (EXP-024): import a 3-row CSV into the Workshop
// 批量卡片 panel, map 标题/正文/署名, pick 3:4 (1080x1440), generate the preview
// grid showing every row title, export the ZIP and prove it holds exactly three
// 1080x1440 PNGs plus manifest.json in row order. No push/publish IPC may run.
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const CSV = `标题,正文,署名
榜单第一名,第一款好物,阿甲
第二款推荐,"性价比**，超值",阿乙
第三款总结,收尾推荐,阿丙`;
const TITLES = ["榜单第一名", "第二款推荐", "第三款总结"];
const WIDTH = 1080;
const HEIGHT = 1440;
const ZIP_SUFFIX = "-bulk.zip";
const MANIFEST = "manifest.json";
const WRITE_CHANNELS = [
  "studio:push-drafts",
  "studio:push-drafts-batch",
  "schedule:create",
  "schedule:reschedule",
  "schedule:queue-save",
];

async function waitForText(page, selector, needle, timeoutMs = 20_000) {
  try {
    await page.waitForFunction(
      ({ selector: target, needle: text }) =>
        (document.querySelector(target)?.textContent || "").includes(text),
      { selector, needle },
      { timeout: timeoutMs },
    );
  } catch {
    const actual = await page.textContent(selector).catch(() => "<missing>");
    throw new Error(`waitForText(${selector}, "${needle}") timed out; actual: "${actual}"`);
  }
}

function readZipEntries(buffer) {
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 65535); i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("ZIP EOCD signature not found");
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  const entries = [];
  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error(`ZIP central directory header ${index} missing`);
    }
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLength);
    entries.push({ name, method, compressedSize, localOffset });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function readEntryData(buffer, entry) {
  const nameLength = buffer.readUInt16LE(entry.localOffset + 26);
  const extraLength = buffer.readUInt16LE(entry.localOffset + 28);
  const start = entry.localOffset + 30 + nameLength + extraLength;
  return buffer.subarray(start, start + entry.compressedSize);
}

function pngSize(bytes) {
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  return { width, height };
}

function check(problems, condition, message) {
  if (!condition) problems.push(message);
}

export async function runBulkCreateFlow({ page, app, problems, exportDir }) {
  const csvDir = await fsp.mkdtemp(path.join(os.tmpdir(), "mediadesk-bulk-e2e-"));
  const csvPath = path.join(csvDir, "bulk-rows.csv");
  await fsp.writeFile(csvPath, CSV, "utf8");
  try {
    await page.click("#tab-workshop");
    await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
    await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });
    const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

    await page.click("#btn-bulk-create");
    await page.waitForSelector("#bulk-create-panel", { timeout: 10_000 });
    await page.setInputFiles("#bulk-csv-file", csvPath);
    await page.waitForFunction(
      () => (document.getElementById("bulk-csv")?.value || "").includes("第三款总结"),
      undefined,
      { timeout: 10_000 },
    );
    await page.waitForFunction(
      () => !document.getElementById("bulk-map-title")?.disabled,
      undefined,
      { timeout: 10_000 },
    );

    await page.click("#bulk-ratio-3-4");
    await page.selectOption("#bulk-map-title", "标题");
    await page.selectOption("#bulk-map-body", "正文");
    await page.selectOption("#bulk-map-byline", "署名");

    await page.click("#btn-bulk-preview");
    await page.waitForFunction(
      (count) => document.getElementById("bulk-preview-grid")?.getAttribute("data-count") === count,
      String(TITLES.length),
      { timeout: 90_000 },
    );
    await waitForText(page, "#bulk-status", `已生成 ${TITLES.length} 张卡片预览`);

    const grid = await page.evaluate(() => {
      const node = document.getElementById("bulk-preview-grid");
      if (!node) return null;
      return {
        width: node.getAttribute("data-width"),
        height: node.getAttribute("data-height"),
        titles: [...node.querySelectorAll(".bulk-card-title")].map((item) => item.textContent || ""),
        files: [...node.querySelectorAll(".bulk-card-file")].map((item) => item.textContent || ""),
        images: node.querySelectorAll(".bulk-card-image").length,
        rows: [...node.querySelectorAll(".bulk-card-tile")].map((item) => item.getAttribute("data-row")),
      };
    });
    if (!grid) {
      problems.push("bulk preview grid did not render");
      return { bulkCards: 0 };
    }
    check(problems, grid.width === String(WIDTH), `bulk preview width is ${grid.width}`);
    check(problems, grid.height === String(HEIGHT), `bulk preview height is ${grid.height}`);
    check(
      problems,
      grid.titles.join("|") === TITLES.join("|"),
      `bulk preview titles are "${grid.titles.join("|")}"`,
    );
    check(problems, grid.images === TITLES.length, `bulk preview rendered ${grid.images} PNG tiles`);
    check(
      problems,
      grid.rows.join(",") === "1,2,3",
      `bulk preview rows are ${grid.rows.join(",")}`,
    );

    await page.click("#btn-bulk-export");
    await page.waitForFunction(
      () => (document.getElementById("bulk-export-path")?.textContent || "").trim().length > 0,
      undefined,
      { timeout: 90_000 },
    );
    await waitForText(page, "#bulk-status", `已导出 ${TITLES.length} 张卡片`);
    const zipPath = (await page.textContent("#bulk-export-path")).trim();
    check(problems, zipPath.endsWith(ZIP_SUFFIX), `bulk ZIP path is "${zipPath}"`);
    check(
      problems,
      path.dirname(zipPath) === path.resolve(exportDir),
      `bulk ZIP was written to "${path.dirname(zipPath)}" instead of ${exportDir}`,
    );

    const archive = await fsp.readFile(zipPath).catch(() => null);
    if (!archive) {
      problems.push(`bulk ZIP ${zipPath} was not written`);
      return { bulkCards: 0 };
    }
    let entries;
    try {
      entries = readZipEntries(archive);
    } catch (error) {
      problems.push(`bulk ZIP is unreadable: ${error.message}`);
      return { bulkCards: 0 };
    }
    const names = entries.map((entry) => entry.name);
    check(problems, entries.length === 4, `bulk ZIP holds ${entries.length} entries, expected 4`);
    check(problems, names[names.length - 1] === MANIFEST, `bulk manifest is "${names[names.length - 1]}"`);
    check(
      problems,
      names.slice(0, TITLES.length).join("|") === TITLES.map((title) => `${title}.png`).join("|"),
      `bulk PNG names are "${names.slice(0, TITLES.length).join("|")}"`,
    );
    check(
      problems,
      entries.every((entry) => entry.method === 0),
      "bulk ZIP is not stored uncompressed",
    );
    for (const entry of entries) {
      if (!entry.name.endsWith(".png")) continue;
      try {
        const size = pngSize(readEntryData(archive, entry));
        check(
          problems,
          size.width === WIDTH && size.height === HEIGHT,
          `bulk PNG ${entry.name} is ${size.width}×${size.height}`,
        );
      } catch (error) {
        problems.push(`bulk PNG ${entry.name} is unreadable: ${error.message}`);
      }
    }
    const manifestEntry = entries.find((entry) => entry.name === MANIFEST);
    if (manifestEntry) {
      try {
        const manifest = JSON.parse(readEntryData(archive, manifestEntry).toString("utf8"));
        check(problems, manifest.count === TITLES.length, `bulk manifest count is ${manifest.count}`);
        check(problems, manifest.width === WIDTH, `bulk manifest width is ${manifest.width}`);
        check(problems, manifest.height === HEIGHT, `bulk manifest height is ${manifest.height}`);
        check(problems, manifest.ratio === "3:4", `bulk manifest ratio is ${manifest.ratio}`);
        const files = Array.isArray(manifest.rows) ? manifest.rows.map((row) => row.file) : [];
        check(
          problems,
          files.join("|") === names.slice(0, TITLES.length).join("|"),
          `bulk manifest files are "${files.join("|")}"`,
        );
      } catch (error) {
        problems.push(`bulk manifest is unreadable: ${error.message}`);
      }
    }

    const usedChannels = await app.evaluate(
      (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
      since,
    );
    for (const channel of ["studio:bulk-preview", "studio:bulk-export"]) {
      check(problems, usedChannels.includes(channel), `E2E never invoked ${channel}`);
    }
    for (const channel of WRITE_CHANNELS) {
      check(problems, !usedChannels.includes(channel), `bulk flow invoked ${channel}`);
    }

    await page.click("#btn-bulk-close");
    await page.waitForFunction(() => !document.getElementById("bulk-create-panel"), undefined, {
      timeout: 10_000,
    });
    return { bulkCards: TITLES.length };
  } finally {
    await fsp.rm(csvDir, { recursive: true, force: true });
  }
}
