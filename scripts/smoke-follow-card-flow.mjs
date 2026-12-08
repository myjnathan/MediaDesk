// Local 关注卡片 E2E (EXP-038): type a URL + caption in the Workshop composer,
// prove the preview's SVG module count matches the locally encoded matrix,
// switch presets, save twice into 素材库 (one deduped asset), insert the saved
// PNG into the draft at the caret, and prove the whole flow is offline and
// never pushes or schedules anything.
const DRAFT_TITLE = "关注卡片草稿";
const DRAFT_BODY = "关注卡片插入位。";
const PAYLOAD = "https://example.com/@creator";
const CAPTION = "关注我，一起写作";
const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch"];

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

export async function runFollowCardFlow({ page, app, problems }) {
  const httpRequests = [];
  const onRequest = (request) => {
    if (/^https?:\/\//iu.test(request.url())) httpRequests.push(request.url());
  };
  page.on("request", onRequest);

  try {
    await page.click("#tab-workshop");
    await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
    await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });

    const priorDraftId = await page.evaluate(() => {
      const button = document.querySelector("#draft-list .draft-item.selected .draft-select");
      return button instanceof HTMLElement ? (button.dataset.draftId ?? null) : null;
    });
    const pushesBefore = await app.evaluate(
      () =>
        (globalThis.__mediadeskIpcCalls ?? []).flatMap((channel, index) =>
          channel === "studio:push-drafts" || channel === "studio:push-drafts-batch"
            ? [index]
            : [],
        ),
    );
    const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

    // A selected draft is required for 插入草稿.
    const beforeCount = await page.locator("#draft-list .draft-select").count();
    await page.click("#btn-new-draft");
    await page.waitForFunction(
      (count) => document.querySelectorAll("#draft-list .draft-select").length > count,
      beforeCount,
      { timeout: 10_000 },
    );
    await page.fill("#draft-title", DRAFT_TITLE);
    await page.fill("#draft-editor", DRAFT_BODY);
    await page.click("#btn-editor-save");
    await waitForText(page, "#editor-status", "已保存");

    await page.click("#btn-follow-card");
    await page.waitForSelector("#follow-card-panel", { timeout: 10_000 });
    await page.fill("#follow-card-payload", PAYLOAD);
    await page.fill("#follow-card-caption", CAPTION);
    await page.waitForSelector("#follow-card-preview", { timeout: 10_000 });
    await waitForText(page, "#follow-card-caption-text", CAPTION);
    await waitForText(page, "#follow-card-preview-size", "1080×1080");

    const preview = await page.evaluate(() => {
      const node = document.getElementById("follow-card-preview");
      return {
        modules: node?.querySelectorAll("rect.follow-qr-module").length ?? 0,
        matrixSize: Number(node?.getAttribute("data-matrix-size") ?? 0),
        moduleCount: Number(node?.getAttribute("data-module-count") ?? 0),
        width: Number(node?.getAttribute("data-width") ?? 0),
        height: Number(node?.getAttribute("data-height") ?? 0),
        quietZone: Number(node?.getAttribute("data-quiet-zone") ?? 0),
      };
    });
    if (preview.width !== 1080 || preview.height !== 1080) {
      problems.push(`follow preview canvas is ${preview.width}x${preview.height}, expected 1080x1080`);
    }
    if (preview.quietZone < 4) problems.push(`follow preview quiet zone is ${preview.quietZone} modules`);
    if (preview.modules === 0) problems.push("follow preview rendered no QR modules");

    const encoded = await page.evaluate(
      async ({ payload, caption }) => {
        const result = await window.creatorhub.invoke("studio:follow-card-render", {
          payload,
          preset: "wechat",
          theme: "apple",
          caption,
        });
        return result?.ok
          ? { moduleCount: result.data.moduleCount, matrixSize: result.data.matrixSize }
          : { error: result?.error ?? "render failed" };
      },
      { payload: PAYLOAD, caption: CAPTION },
    );
    if (!("moduleCount" in encoded)) {
      problems.push(`studio:follow-card-render failed: ${JSON.stringify(encoded)}`);
    } else {
      if (preview.modules !== encoded.moduleCount) {
        problems.push(
          `preview SVG has ${preview.modules} modules but the encoded matrix has ${encoded.moduleCount}`,
        );
      }
      if (preview.matrixSize !== encoded.matrixSize) {
        problems.push(`preview matrix size ${preview.matrixSize} != encoded ${encoded.matrixSize}`);
      }
    }

    // Preset switch resizes the canvas but keeps the code local.
    await page.click("#follow-card-preset-xhs");
    await waitForText(page, "#follow-card-preview-size", "1080×1440");
    const xhs = await page.evaluate(() => {
      const node = document.getElementById("follow-card-preview");
      return {
        width: Number(node?.getAttribute("data-width") ?? 0),
        height: Number(node?.getAttribute("data-height") ?? 0),
        preset: node?.getAttribute("data-preset"),
      };
    });
    if (xhs.width !== 1080 || xhs.height !== 1440 || xhs.preset !== "xhs") {
      problems.push(`xhs preset preview is ${xhs.width}x${xhs.height} (${xhs.preset})`);
    }
    await page.click("#follow-card-preset-wechat");
    await waitForText(page, "#follow-card-preview-size", "1080×1080");

    // Save twice: identical bytes must dedupe to a single asset.
    await page.click("#btn-follow-card-save");
    await waitForText(page, "#follow-card-status", "已保存到素材库");
    await page.waitForFunction(
      () => document.getElementById("media-library-drawer")?.open === true,
      undefined,
      { timeout: 10_000 },
    );
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll("#media-grid .media-name")].some((node) =>
          (node.textContent || "").startsWith("follow-wechat-"),
        ),
      undefined,
      { timeout: 10_000 },
    );
    await page.click("#btn-follow-card-save");
    await waitForText(page, "#follow-card-status", "去重");

    const saved = await page.evaluate(async (fileName) => {
      const result = await window.creatorhub.invoke("media:list");
      const assets = result?.ok ? result.data.assets : [];
      const matches = assets.filter((asset) => asset.fileName === fileName);
      return {
        count: matches.length,
        ref: matches[0]?.ref ?? null,
        sha256: matches[0]?.sha256 ?? null,
      };
    }, "follow-wechat-1080x1080.png");
    if (saved.count !== 1) {
      problems.push(`follow card save produced ${saved.count} assets, expected one deduped asset`);
    }

    // Insert at the caret; the markdown must point at the saved PNG asset.
    await page.evaluate(() => {
      const node = document.getElementById("draft-editor");
      if (!(node instanceof HTMLTextAreaElement)) throw new Error("draft editor missing");
      node.focus();
      node.setSelectionRange(0, 0);
    });
    await page.click("#btn-follow-card-insert");
    await page.waitForFunction(
      (ref) => {
        const value = document.getElementById("draft-editor")?.value || "";
        return value.startsWith("![") && value.includes(`](${ref})`);
      },
      saved.ref,
      { timeout: 10_000 },
    );
    const inserted = await page.inputValue("#draft-editor");
    if (!inserted.includes(CAPTION)) problems.push("inserted markdown lost the card caption as alt text");

    // Draft-First: nothing pushed or scheduled by this feature.
    const pushesAfter = await app.evaluate(
      () =>
        (globalThis.__mediadeskIpcCalls ?? []).flatMap((channel, index) =>
          channel === "studio:push-drafts" || channel === "studio:push-drafts-batch"
            ? [index]
            : [],
        ),
    );
    if (pushesAfter.join(",") !== pushesBefore.join(",")) {
      problems.push("follow card save must never trigger a draft push");
    }
    const usedChannels = await app.evaluate(
      (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
      since,
    );
    for (const channel of ["studio:follow-card-render", "studio:follow-card-save"]) {
      if (!usedChannels.includes(channel)) problems.push(`E2E never invoked ${channel}`);
    }
    for (const channel of PUSH_CHANNELS) {
      if (usedChannels.includes(channel)) problems.push(`follow card flow invoked ${channel}`);
    }

    await page.click("#btn-follow-card-close");
    await page.waitForFunction(() => !document.getElementById("follow-card-panel"), undefined, {
      timeout: 10_000,
    });
    await page.click("#media-library-drawer > summary");
    await page.waitForFunction(
      () => document.getElementById("media-library-drawer")?.open === false,
      undefined,
      { timeout: 10_000 },
    );

    if (priorDraftId) {
      await page.evaluate((id) => {
        const button = document.querySelector(`#draft-list .draft-select[data-draft-id="${CSS.escape(id)}"]`);
        if (button instanceof HTMLElement) button.click();
      }, priorDraftId);
    }

    if (httpRequests.length > 0) {
      problems.push(`follow card flow made ${httpRequests.length} HTTP request(s): ${httpRequests[0]}`);
    }
    return { followCardsSaved: 1 };
  } finally {
    page.off("request", onRequest);
  }
}
