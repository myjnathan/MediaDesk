// Newsletter email edition E2E (EXP-012): seed a draft with a library image,
// preview the email-safe HTML at 600px and 375px in Workshop, switch to the
// dark token set, export .html/.eml, and prove Draft-First is preserved.
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";

const FIXTURE_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const FIXTURE_BYTES = Buffer.from(FIXTURE_BASE64, "base64");
const FIXTURE_ID = crypto.createHash("sha256").update(FIXTURE_BYTES).digest("hex");
const SUBJECT = "Weekly 12";
const PREHEADER = "本期摘要。";
const DRAFT_TITLE = "邮件通讯草稿";
const DRAFT_BODY = `# 本周精选\n\n正文段落。\n\n![配图](asset://${FIXTURE_ID})`;
const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch"];

async function waitForText(page, selector, needle, timeoutMs = 15_000) {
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

async function waitForFile(directory, pattern, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const entries = await fsp.readdir(directory).catch(() => []);
    const match = entries.find((entry) => pattern.test(entry));
    if (match) return path.join(directory, match);
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return null;
}

async function compiledHtml(page) {
  return page.evaluate(
    () => document.getElementById("newsletter-preview")?.getAttribute("data-html") ?? "",
  );
}

export async function runNewsletterFlow({ page, app, problems, exportDir }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });

  const priorDraftId = await page.evaluate(() => {
    const button = document.querySelector("#draft-list .draft-item.selected .draft-select");
    return button instanceof HTMLElement ? (button.dataset.draftId ?? null) : null;
  });
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  // Import the fixture (deduped if an earlier flow already did) so the draft's
  // asset:// reference resolves through the EXP-006 library.
  await page.click("#media-library-drawer > summary");
  await page.waitForFunction(() => document.getElementById("media-library-drawer")?.open === true);
  await page.setInputFiles("#media-import-input", {
    name: "fixture.png",
    mimeType: "image/png",
    buffer: FIXTURE_BYTES,
  });
  await page.waitForSelector(`#media-grid .media-tile[data-asset-id="${FIXTURE_ID}"]`, { timeout: 10_000 });
  await page.click("#media-library-drawer > summary");
  await page.waitForFunction(() => document.getElementById("media-library-drawer")?.open === false);

  // Seed the draft that the newsletter compiles.
  const beforeCount = await page.locator("#draft-list .draft-select").count();
  await page.click("#btn-new-draft");
  await page.waitForFunction(
    (count) => document.querySelectorAll("#draft-list .draft-select").length > count,
    beforeCount,
    { timeout: 10_000 },
  );
  await page.fill("#draft-title", DRAFT_TITLE);
  await page.fill("#draft-editor", DRAFT_BODY);
  await page.waitForFunction(
    (value) => document.getElementById("draft-editor")?.value === value,
    DRAFT_BODY,
    { timeout: 10_000 },
  );
  await page.click("#btn-editor-save");
  await waitForText(page, "#editor-status", "已保存");

  // Open the 邮件通讯 panel and fill subject/preheader.
  await page.click("#btn-newsletter");
  await page.waitForSelector("#newsletter-panel", { timeout: 10_000 });
  await page.fill("#newsletter-subject", SUBJECT);
  await page.fill("#newsletter-preheader", PREHEADER);
  await page.waitForFunction(
    ({ subject, preheader }) => {
      const doc = document.getElementById("newsletter-preview")?.getAttribute("data-html") ?? "";
      return doc.includes(subject) && doc.includes(preheader) && doc.includes("cid:");
    },
    { subject: SUBJECT, preheader: PREHEADER },
    { timeout: 15_000 },
  ).catch(async () => {
    const doc = await compiledHtml(page);
    throw new Error(`newsletter preview did not render subject/preheader/cid; html starts: ${doc.slice(0, 200)}`);
  });

  const desktop = await compiledHtml(page);
  if (!desktop.includes(`cid:${FIXTURE_ID}`)) problems.push("newsletter preview has no cid image");
  if (/<script/i.test(desktop)) problems.push("newsletter preview contains <script>");
  if (/<link\b/i.test(desktop)) problems.push("newsletter preview contains <link>");
  if (/display\s*:\s*(flex|grid)/i.test(desktop)) problems.push("newsletter preview uses flex/grid layout");
  if (/position\s*:\s*absolute/i.test(desktop)) problems.push("newsletter preview uses absolute positioning");
  if (!/max-width:600px/.test(desktop)) problems.push("newsletter preview lacks max-width:600px");
  if ((await page.getAttribute("#newsletter-preview-frame", "data-width")) !== "600") {
    problems.push("newsletter desktop frame is not 600px");
  }

  // 桌面/手机 keeps the same compiled HTML, only the frame width changes.
  await page.click("#newsletter-layout-mobile");
  await page.waitForFunction(
    () => document.getElementById("newsletter-preview-frame")?.getAttribute("data-width") === "375",
    undefined,
    { timeout: 10_000 },
  );
  if ((await compiledHtml(page)) !== desktop) {
    problems.push("newsletter 375px frame changed the compiled HTML");
  }
  const mobileWidth = await page.evaluate(
    () => getComputedStyle(document.getElementById("newsletter-preview-frame")).width,
  );
  if (mobileWidth !== "375px") problems.push(`newsletter mobile frame width is ${mobileWidth}, not 375px`);
  await page.click("#newsletter-layout-desktop");

  // 深色 swaps in the ink token map, changing the rendered colors.
  await page.click("#newsletter-dark-toggle");
  await page.waitForFunction(
    () => document.getElementById("newsletter-preview-frame")?.getAttribute("data-theme") === "ink",
    undefined,
    { timeout: 15_000 },
  );
  const dark = await compiledHtml(page);
  if (dark === desktop) problems.push("newsletter dark toggle did not change the rendered HTML");
  if (!dark.includes("#14161a")) problems.push("newsletter dark preview does not use ink tokens");
  const darkBackground = await page.evaluate(
    () => getComputedStyle(document.getElementById("newsletter-preview")).backgroundColor,
  );
  if (darkBackground !== "rgb(20, 22, 26)") {
    problems.push(`newsletter dark preview background is ${darkBackground}, not the ink token`);
  }

  // Export writes one .html and one .eml into the E2E export directory.
  await page.click("#btn-newsletter-export");
  await waitForText(page, "#newsletter-status", "已导出", 20_000);
  const htmlPath = await waitForFile(exportDir, /\.html$/);
  const emlPath = await waitForFile(exportDir, /\.eml$/);
  if (!htmlPath) problems.push(`newsletter .html was not written under ${exportDir}`);
  if (!emlPath) problems.push(`newsletter .eml was not written under ${exportDir}`);
  if (htmlPath && emlPath) {
    const html = await fsp.readFile(htmlPath, "utf8");
    const eml = await fsp.readFile(emlPath, "utf8");
    if (!html.includes(SUBJECT)) problems.push("exported .html is missing the subject");
    if (!html.includes(PREHEADER)) problems.push("exported .html is missing the preheader");
    if (!html.includes(`cid:${FIXTURE_ID}`)) problems.push("exported .html has no cid image");
    if (!eml.includes("multipart/alternative")) problems.push("exported .eml lacks multipart/alternative");
    if (!eml.includes(`Content-ID: <${FIXTURE_ID}>`)) problems.push("exported .eml has no CID attachment");
    if (!eml.includes(`cid:${FIXTURE_ID}`)) problems.push("exported .eml HTML part has no cid image");
  }

  // Draft-First: preview/export must never push or schedule.
  const usedChannels = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  for (const channel of ["studio:newsletter-preview", "studio:newsletter-export"]) {
    if (!usedChannels.includes(channel)) problems.push(`E2E never invoked ${channel}`);
  }
  for (const channel of PUSH_CHANNELS) {
    if (usedChannels.includes(channel)) problems.push(`newsletter flow invoked ${channel}`);
  }

  await page.click("#btn-newsletter-close");
  await page.waitForFunction(() => !document.getElementById("newsletter-panel"), undefined, {
    timeout: 10_000,
  });

  if (priorDraftId) {
    await page.evaluate((id) => {
      const button = document.querySelector(`#draft-list .draft-select[data-draft-id="${CSS.escape(id)}"]`);
      if (button instanceof HTMLElement) button.click();
    }, priorDraftId);
  }

  return { newsletterExports: 1 };
}
