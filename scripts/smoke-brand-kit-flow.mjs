// Local Brand Kit E2E (EXP-042): seed a multi-colour logo into 素材库, extract
// its palette in the Workshop 品牌资料 panel, save and apply a readable kit,
// then prove the rendered quote PNG's dominant colours are the kit background +
// accent, the UI chrome still resolves design-tokens, the contrast guardrail
// blocks an unreadable apply until confirmed, and nothing is pushed or scheduled.
const SEEDED_RED = { r: 200, g: 32, b: 48 };
const KIT_BACKGROUND = "#0d1117";
const KIT_ACCENT = "#58a6ff";
const READABLE_COLORS = {
  background: KIT_BACKGROUND,
  foreground: "#f0f6fc",
  accent: KIT_ACCENT,
  muted: "#8b949e",
  surface: "#161b22",
};
const LOW_CONTRAST = {
  background: "#ffffff",
  foreground: "#f4f4f4",
  accent: "#f0f0f0",
  muted: "#f2f2f2",
  surface: "#ffffff",
};
const PUSH_SCHEDULE = [
  "studio:push-drafts",
  "studio:push-drafts-batch",
  "schedule:create",
  "schedule:reschedule",
  "schedule:queue-save",
  "schedule:complete",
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

async function setColors(page, colors) {
  await page.evaluate((values) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    for (const [role, value] of Object.entries(values)) {
      const input = document.getElementById(`brand-kit-color-${role}`);
      if (!(input instanceof HTMLInputElement) || !setter) continue;
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }, colors);
}

function channelDistance(a, b) {
  return Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));
}

function hexToRgb(hex) {
  return {
    r: Number.parseInt(hex.slice(1, 3), 16),
    g: Number.parseInt(hex.slice(3, 5), 16),
    b: Number.parseInt(hex.slice(5, 7), 16),
  };
}

export async function runBrandKitFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  // Seed a 64x64 PNG with three colour bands straight from the renderer canvas.
  const seeded = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { error: "no 2d context" };
    ctx.fillStyle = "rgb(200,32,48)";
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = "rgb(32,96,200)";
    ctx.fillRect(0, 0, 64, 15);
    ctx.fillStyle = "rgb(32,160,96)";
    ctx.fillRect(0, 55, 64, 9);
    const dataUrl = canvas.toDataURL("image/png");
    const base64 = dataUrl.split(",")[1];
    const result = await window.creatorhub.invoke("media:import", {
      fileName: "brand-logo.png",
      base64,
    });
    return result?.ok
      ? { assetId: result.data.asset.id }
      : { error: result?.error ?? "media import failed" };
  });
  if (!seeded.assetId) {
    problems.push(`brand logo seeding failed: ${JSON.stringify(seeded)}`);
    return {};
  }

  await page.click("#btn-brand-kit");
  await page.waitForSelector("#brand-kit-panel", { timeout: 10_000 });
  await page.waitForFunction(
    (assetId) => Boolean(document.querySelector(`#brand-kit-logo option[value="${assetId}"]`)),
    seeded.assetId,
    { timeout: 20_000 },
  );
  await page.selectOption("#brand-kit-logo", seeded.assetId);
  await page.waitForFunction(
    () => document.querySelectorAll("#brand-kit-palette .brand-kit-swatch").length >= 2,
    undefined,
    { timeout: 20_000 },
  );

  // The dominant extracted colour must be the seeded red band.
  const palette = await page.evaluate(() =>
    [...document.querySelectorAll("#brand-kit-palette .brand-kit-swatch")].map(
      (node) => node.getAttribute("data-color") ?? "",
    ),
  );
  const dominant = palette[0] ? hexToRgb(palette[0]) : null;
  if (!dominant || channelDistance(dominant, SEEDED_RED) > 16) {
    problems.push(`extracted dominant colour ${palette[0]} does not match the seeded red`);
  }

  // Save and apply a WCAG-readable kit, then let the preview render.
  await page.fill("#brand-kit-name", "E2E 品牌");
  await setColors(page, READABLE_COLORS);
  await page.click("#btn-brand-kit-apply");
  await waitForText(page, "#brand-kit-status", "品牌资料已应用");
  await page.waitForFunction(
    () => {
      const img = document.getElementById("brand-kit-preview-quote");
      return (
        img instanceof HTMLImageElement &&
        img.complete &&
        img.naturalWidth > 0 &&
        (img.getAttribute("src") || "").startsWith("data:image/png")
      );
    },
    undefined,
    { timeout: 30_000 },
  );

  // Sample the actual rendered quote PNG: background dominates, accent is present.
  const sampled = await page.evaluate(async (accent) => {
    const img = document.getElementById("brand-kit-preview-quote");
    if (!(img instanceof HTMLImageElement)) return { error: "missing preview" };
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { error: "no 2d context" };
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const counts = new Map();
    let accentPixels = 0;
    for (let offset = 0; offset < data.length; offset += 4) {
      if (data[offset + 3] === 0) continue;
      const r = data[offset];
      const g = data[offset + 1];
      const b = data[offset + 2];
      if (Math.abs(r - accent.r) <= 8 && Math.abs(g - accent.g) <= 8 && Math.abs(b - accent.b) <= 8) {
        accentPixels += 1;
      }
      const key = (r << 16) | (g << 8) | b;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const top = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([key, count]) => ({
        r: (key >> 16) & 0xff,
        g: (key >> 8) & 0xff,
        b: key & 0xff,
        count,
      }));
    return { width: canvas.width, height: canvas.height, top, accentPixels };
  }, hexToRgb(KIT_ACCENT));
  if (sampled.error || !Array.isArray(sampled.top)) {
    problems.push(`quote PNG sampling failed: ${JSON.stringify(sampled)}`);
  } else {
    const background = hexToRgb(KIT_BACKGROUND);
    if (!sampled.top[0] || channelDistance(sampled.top[0], background) > 2) {
      problems.push(
        `quote PNG dominant colour ${JSON.stringify(sampled.top[0])} is not the kit background`,
      );
    }
    if (!(sampled.accentPixels > 0)) {
      problems.push("quote PNG is missing the kit accent colour");
    }
  }

  // UI chrome still comes from design-tokens.css, never the brand content theme.
  const chrome = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return {
      brandBlue: style.getPropertyValue("--brand-blue").trim(),
      graphite: style.getPropertyValue("--graphite-900").trim(),
    };
  });
  if (chrome.brandBlue.length === 0 || chrome.graphite.length === 0) {
    problems.push("renderer chrome lost its design-tokens.css variables");
  }

  // Guardrail: an unreadable kit warns and leaves storage/active untouched.
  const beforeGuard = await page.evaluate(async () => {
    const result = await window.creatorhub.invoke("studio:brand-kit-list");
    return result?.ok
      ? { activeId: result.data.activeId, count: result.data.kits.length }
      : { error: result?.error ?? null };
  });
  await setColors(page, LOW_CONTRAST);
  await page.click("#btn-brand-kit-apply");
  await page.waitForSelector("#btn-brand-kit-confirm", { timeout: 20_000 });
  const warning = await page.evaluate(
    () => document.getElementById("brand-kit-warning")?.textContent ?? "",
  );
  if (!warning.includes("→")) problems.push("contrast warning is missing the adjusted colours");
  const afterGuard = await page.evaluate(async () => {
    const result = await window.creatorhub.invoke("studio:brand-kit-list");
    return result?.ok
      ? { activeId: result.data.activeId, count: result.data.kits.length }
      : { error: result?.error ?? null };
  });
  if (beforeGuard.error || afterGuard.error) {
    problems.push("brand kit list failed during the guardrail check");
  } else if (
    afterGuard.activeId !== beforeGuard.activeId ||
    afterGuard.count !== beforeGuard.count
  ) {
    problems.push("low-contrast apply changed storage before the creator confirmed");
  }
  await page.click("#btn-brand-kit-cancel");

  // Draft-First: every brand-kit channel fired, none of the push/schedule ones.
  const usedChannels = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  for (const channel of [
    "media:import",
    "studio:brand-kit-list",
    "studio:brand-kit-extract-palette",
    "studio:brand-kit-save",
    "studio:brand-kit-preview",
  ]) {
    if (!usedChannels.includes(channel)) problems.push(`E2E never invoked ${channel}`);
  }
  for (const channel of PUSH_SCHEDULE) {
    if (usedChannels.includes(channel)) problems.push(`brand kit flow invoked ${channel}`);
  }

  await page.click("#btn-brand-kit-close");
  await page.waitForFunction(() => !document.getElementById("brand-kit-panel"), undefined, {
    timeout: 10_000,
  });

  return { brandKitsApplied: 1 };
}
