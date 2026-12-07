import assert from "node:assert/strict";
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  buildNewsletterEml,
  buildPlainTextAlternative,
  compileNewsletterHtml,
} from "../packages/core/src/studio/newsletter.ts";
import type {
  NewsletterAssetInput,
} from "../packages/core/src/studio/newsletter.ts";
import type {
  StudioNewsletterExportResponse,
  StudioNewsletterPreviewResponse,
} from "../apps/desktop/src/shared/ipc-studio-types.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

const TOKENS: Record<string, string> = {
  "--studio-bg": "#ffffff",
  "--studio-fg": "#1d1d1f",
  "--studio-muted": "#6e6e73",
  "--studio-accent": "#007aff",
  "--studio-rule": "#d2d2d7",
  "--studio-quote-bg": "#f5f5f7",
  "--studio-code-bg": "#f5f5f7",
  "--studio-title": "#1d1d1f",
};

const PNG_BYTES = new Uint8Array(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  ),
);
const ASSET_ID = crypto.createHash("sha256").update(PNG_BYTES).digest("hex");

const ASSET: NewsletterAssetInput = {
  id: ASSET_ID,
  mime: "image/png",
  fileName: "pixel.png",
  bytes: PNG_BYTES,
};

const BODY = [
  "# 本周精选",
  "",
  "**加粗**正文与[官网链接](https://example.com)。",
  "",
  `![配图](asset://${ASSET_ID})`,
  "",
  `![再来一张](asset://${ASSET_ID})`,
  "",
  "> 引用：保持本地优先。",
  "",
  "- 第一项",
  "- 第二项",
  "",
  "```",
  "const a = 1;",
  "```",
  "",
  "---",
].join("\n");

function compileTokens() {
  const result = compileNewsletterHtml({
    markdown: BODY,
    title: "本周精选",
    subject: "Weekly 12",
    preheader: "本期精选：本地创作与邮件排版。",
    theme: "apple",
    tokens: TOKENS,
    assets: [ASSET],
  });
  if (!result.ok) throw new Error(`compile failed: ${result.code} ${result.message}`);
  return result;
}

test("compileNewsletterHtml emits email-safe inline markup with cid images", () => {
  const result = compileTokens();
  const html = result.html;

  assert.ok(html.includes('role="presentation"'));
  assert.ok(html.includes("max-width:600px"));
  assert.ok(html.includes("本期精选：本地创作与邮件排版。"));
  assert.ok(/<span[^>]*display:none/.test(html) || /display:none/.test(html));
  assert.equal((html.match(/src="cid:/g) ?? []).length, 2);
  assert.ok(html.includes(`src="cid:${ASSET_ID}"`));

  assert.ok(!/<script/i.test(html));
  assert.ok(!/<style/i.test(html));
  assert.ok(!/<link/i.test(html));
  assert.ok(!/display\s*:\s*flex/i.test(html));
  assert.ok(!/display\s*:\s*grid/i.test(html));
  assert.ok(!/position\s*:\s*absolute/i.test(html));

  const tokenValues = new Set(Object.values(TOKENS).map((value) => value.toLowerCase()));
  const literals = new Set(
    [...html.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((match) => match[0].toLowerCase()),
  );
  for (const literal of literals) {
    assert.ok(tokenValues.has(literal), `literal color ${literal} is not from the token map`);
  }
  assert.ok(!/rgba?\(/i.test(html), "the compiler must not introduce rgb/rgba literals");

  assert.deepEqual(result.cidIds, [ASSET_ID]);
  const again = compileTokens();
  assert.equal(again.html, html, "identical input compiles byte-identically");
});

test("compileNewsletterHtml validates subject, preheader and asset resolution", () => {
  const badSubject = compileNewsletterHtml({
    markdown: "正文",
    subject: "   ",
    preheader: "",
    theme: "apple",
    tokens: TOKENS,
  });
  assert.equal(badSubject.ok, false);
  if (!badSubject.ok) assert.equal(badSubject.code, "NEWSLETTER_INVALID_INPUT");

  const longPreheader = compileNewsletterHtml({
    markdown: "正文",
    subject: "主题",
    preheader: "x".repeat(141),
    theme: "apple",
    tokens: TOKENS,
  });
  assert.equal(longPreheader.ok, false);
  if (!longPreheader.ok) assert.equal(longPreheader.code, "NEWSLETTER_INVALID_INPUT");

  const maxPreheader = compileNewsletterHtml({
    markdown: "正文",
    subject: "主题",
    preheader: "x".repeat(140),
    theme: "apple",
    tokens: TOKENS,
  });
  assert.equal(maxPreheader.ok, true);

  const missing = compileNewsletterHtml({
    markdown: "![丢失](asset://deadbeef)",
    subject: "主题",
    preheader: "",
    theme: "apple",
    tokens: TOKENS,
    assets: [ASSET],
  });
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.code, "MEDIA_ASSET_MISSING");
});

test("buildPlainTextAlternative strips markdown and renders links as label (url)", () => {
  const markdown =
    "# 标题！\n\n**粗体**文字，[官网](https://example.com)（备注）。\n\n> 引用：好。\n\n- 第一项\n- 第二项\n\n`code` 行。\n\n---";
  const text = buildPlainTextAlternative(markdown);
  assert.ok(!text.includes("#"));
  assert.ok(!text.includes("**"));
  assert.ok(!text.includes("`"));
  assert.ok(text.includes("标题！"));
  assert.ok(text.includes("官网 (https://example.com)"));
  assert.ok(text.includes("（备注）"));
  assert.ok(text.includes("引用：好。"));
  assert.ok(text.includes("第一项"));
  assert.ok(text.includes("code 行。"));
  assert.equal(buildPlainTextAlternative(markdown), text, "plain text output is deterministic");
});

test("buildNewsletterEml emits CRLF multipart/alternative with related CID parts", () => {
  const compiled = compileTokens();
  const date = new Date("2026-12-07T00:00:00.000Z");
  const eml = buildNewsletterEml({
    subject: "Weekly 12",
    preheader: compiled.preheader,
    html: compiled.html,
    text: compiled.text,
    assets: [ASSET],
    date,
  });

  assert.equal(eml.replace(/\r\n/g, "").includes("\n"), false, "every line must use CRLF");
  assert.ok(eml.includes("MIME-Version: 1.0"));
  assert.ok(eml.indexOf("Content-Type: text/plain") < eml.indexOf("Content-Type: text/html"));
  assert.ok(eml.includes("multipart/related"));
  assert.equal((eml.match(new RegExp(`Content-ID: <${ASSET_ID}>`, "g")) ?? []).length, 1);
  assert.equal((eml.match(/Content-ID:/g) ?? []).length, 1);
  assert.ok(
    eml.includes(Buffer.from(PNG_BYTES).toString("base64").slice(0, 60)),
    "asset bytes are base64 encoded",
  );
  assert.ok(eml.includes(`cid:${ASSET_ID}`));

  const repeated = buildNewsletterEml({
    subject: "Weekly 12",
    preheader: compiled.preheader,
    html: compiled.html,
    text: compiled.text,
    assets: [ASSET],
    date,
  });
  assert.equal(repeated, eml, "identical input produces an identical .eml");

  const plain = compileNewsletterHtml({
    markdown: "只有文字。",
    subject: "Weekly 12",
    preheader: "无图。",
    theme: "apple",
    tokens: TOKENS,
  });
  assert.equal(plain.ok, true);
  if (!plain.ok) return;
  const noImages = buildNewsletterEml({
    subject: "Weekly 12",
    preheader: plain.preheader,
    html: plain.html,
    text: plain.text,
    assets: [],
    date,
  });
  assert.ok(!noImages.includes("multipart/related"));
  assert.ok(noImages.indexOf("Content-Type: text/plain") < noImages.indexOf("Content-Type: text/html"));
});

test("studio:newsletter-preview compiles the selected draft with cid images", async () => {
  const harness = await makeStudioHarness({
    withMediaLibrary: true,
    draftTitle: "周报",
    draftMarkdown: `# 周报\n\n![配图](asset://${ASSET_ID})`,
  });
  await harness.mediaLibrary.importImage({ bytes: PNG_BYTES, fileName: "pixel.png" });

  const preview = expectOk<StudioNewsletterPreviewResponse>(
    await harness.handlers["studio:newsletter-preview"]({
      draftId: harness.draftId,
      subject: "Weekly 12",
      preheader: "本期摘要。",
      theme: "apple",
    }),
  );
  assert.equal(preview.theme, "apple");
  assert.equal(preview.subject, "Weekly 12");
  assert.ok(preview.html.includes(`src="cid:${ASSET_ID}"`));
  assert.ok(preview.html.includes("本期摘要。"));
  assert.deepEqual(preview.cidIds, [ASSET_ID]);

  const dark = expectOk<StudioNewsletterPreviewResponse>(
    await harness.handlers["studio:newsletter-preview"]({
      draftId: harness.draftId,
      subject: "Weekly 12",
      preheader: "本期摘要。",
      theme: "ink",
    }),
  );
  assert.notEqual(dark.html, preview.html, "theme tokens change the rendered colors");
});

test("studio:newsletter-export writes one .html and one .eml without any push", async () => {
  const directory = await fsp.mkdtemp(path.join(os.tmpdir(), "mediadesk-newsletter-"));
  const writes: { filePath: string; data: Uint8Array }[] = [];
  const harness = await makeStudioHarness({
    withMediaLibrary: true,
    draftTitle: "周报",
    draftMarkdown: `# 周报\n\n![配图](asset://${ASSET_ID})\n\n![重复](asset://${ASSET_ID})`,
    chooseDirectory: async () => directory,
    writeFile: async (filePath, data) => {
      writes.push({ filePath, data });
      await fsp.writeFile(filePath, data);
    },
  });
  await harness.mediaLibrary.importImage({ bytes: PNG_BYTES, fileName: "pixel.png" });
  const draftBefore = (await harness.runtime.getDraft(harness.draftId)).markdown;

  const exported = expectOk<StudioNewsletterExportResponse>(
    await harness.handlers["studio:newsletter-export"]({
      draftId: harness.draftId,
      subject: "Weekly 12",
      preheader: "本期摘要。",
      theme: "apple",
    }),
  );
  assert.equal(exported.cancelled, false);
  if (exported.cancelled) return;
  assert.equal(exported.files.length, 2);
  assert.ok(exported.files.some((file) => file.endsWith(".html")));
  assert.ok(exported.files.some((file) => file.endsWith(".eml")));

  const htmlFile = writes.find((write) => write.filePath.endsWith(".html"));
  const emlFile = writes.find((write) => write.filePath.endsWith(".eml"));
  assert.ok(htmlFile && emlFile);
  const html = Buffer.from(htmlFile.data).toString("utf8");
  const eml = Buffer.from(emlFile.data).toString("utf8");
  assert.ok(html.includes("Weekly 12"));
  assert.ok(html.includes("本期摘要。"));
  assert.equal((html.match(new RegExp(`cid:${ASSET_ID}`, "g")) ?? []).length, 2);
  assert.ok(eml.includes("Content-Type: text/plain"));
  assert.equal((eml.match(new RegExp(`Content-ID: <${ASSET_ID}>`, "g")) ?? []).length, 1);

  assert.equal(harness.pushes.length, 0, "newsletter export never pushes a draft");
  assert.equal((await harness.runtime.getDraft(harness.draftId)).markdown, draftBefore);
});

test("studio:newsletter-export rejects invalid input and missing assets without writing", async () => {
  const writes: string[] = [];
  const harness = await makeStudioHarness({
    withMediaLibrary: true,
    draftTitle: "周报",
    draftMarkdown: "# 周报\n\n正文",
    chooseDirectory: async () => os.tmpdir(),
    writeFile: async (filePath) => {
      writes.push(filePath);
    },
  });

  const base = {
    draftId: harness.draftId,
    subject: "Weekly 12",
    preheader: "",
    theme: "apple" as const,
  };
  assert.equal(
    expectError(await harness.handlers["studio:newsletter-export"]({ ...base, subject: "  " })).code,
    "NEWSLETTER_INVALID_INPUT",
  );
  assert.equal(
    expectError(
      await harness.handlers["studio:newsletter-export"]({ ...base, preheader: "x".repeat(141) }),
    ).code,
    "NEWSLETTER_INVALID_INPUT",
  );
  assert.equal(
    expectError(
      await harness.handlers["studio:newsletter-preview"]({
        markdown: "![丢失](asset://0000000000000000000000000000000000000000000000000000000000000000)",
        subject: base.subject,
        preheader: base.preheader,
        theme: base.theme,
      }),
    ).code,
    "MEDIA_ASSET_MISSING",
  );
  assert.equal(writes.length, 0);
  assert.equal(harness.pushes.length, 0);
  assert.equal((await harness.runtime.getDraft(harness.draftId)).markdown, "# 周报\n\n正文");
});
