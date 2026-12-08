import fs from "node:fs/promises";
import path from "node:path";

export async function waitForFile(dir, pattern, timeoutMs = 15_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const names = await fs.readdir(dir);
      const match = names.find((name) => pattern.test(name));
      if (match) return path.join(dir, match);
    } catch {
      // The export directory is created by the handler on first export.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return null;
}

export async function waitForText(page, selector, needle, timeoutMs = 10_000) {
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
