import assert from "node:assert/strict";
import test from "node:test";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import {
  tagLinksForPlatform,
  validateUtmPreset,
} from "../packages/core/src/studio/utm.ts";
import {
  UTM_PRESETS_STORAGE_KEY,
  UtmPresetStore,
  UtmStoreError,
} from "../packages/core/src/studio/utm-store.ts";
import {
  createFootnoteState,
  renderCompiledInlineWithFootnotes,
} from "../packages/core/src/studio/wechat-footnotes.ts";
import { buildCompliantTweet, X_TWEET_LIMIT } from "../packages/core/src/studio/tweet.ts";
import type {
  StudioUtmConfigGetResponse,
  StudioUtmConfigSaveResponse,
  StudioUtmPreviewResponse,
} from "../apps/desktop/src/shared/ipc-contract.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

const XHS_CONFIG = { source: "xiaohongshu", medium: "social", campaign: "秋季新品" };

test("tagLinksForPlatform merges UTM parameters, preserves ref and fragment, and is idempotent", () => {
  const result = tagLinksForPlatform("[文档](https://example.com/a?ref=1#top)", XHS_CONFIG);
  assert.equal(result.links.length, 1);
  const tagged = new URL(result.links[0]!.after);
  assert.equal(tagged.searchParams.get("ref"), "1");
  assert.equal(tagged.hash, "#top");
  assert.equal(tagged.searchParams.get("utm_source"), "xiaohongshu");
  assert.equal(tagged.searchParams.get("utm_medium"), "social");
  assert.equal(tagged.searchParams.get("utm_campaign"), "秋季新品");
  assert.ok(result.markdown.includes("%E7%A7%8B%E5%AD%A3%E6%96%B0%E5%93%81"));
  assert.ok(result.markdown.startsWith("[文档](https://example.com/a?ref=1&utm_source="));

  const again = tagLinksForPlatform(result.markdown, XHS_CONFIG);
  assert.equal(again.markdown, result.markdown);
  assert.equal((again.markdown.match(/utm_source=/g) ?? []).length, 1);
  assert.equal((again.markdown.match(/utm_campaign=/g) ?? []).length, 1);
});

test("tagLinksForPlatform skips untaggable targets byte-for-byte", () => {
  const input = [
    "![图片](asset://asset-1)",
    "[相对](./drafts/a.md)",
    "[邮件](mailto:a@example.com)",
    "[电话](tel:+8610000000)",
    "[锚](#top)",
    "裸链 https://example.com/keep",
  ].join("\n\n");
  const result = tagLinksForPlatform(input, XHS_CONFIG);
  const kept = [
    "![图片](asset://asset-1)",
    "[相对](./drafts/a.md)",
    "[邮件](mailto:a@example.com)",
    "[电话](tel:+8610000000)",
    "[锚](#top)",
    "裸链 https://example.com/keep?utm_source=xiaohongshu&utm_medium=social&utm_campaign=%E7%A7%8B%E5%AD%A3%E6%96%B0%E5%93%81",
  ].join("\n\n");
  assert.equal(result.markdown, kept);
  assert.equal(result.links.length, 1);
  assert.equal(result.links[0]!.before, "https://example.com/keep");
});

test("tagLinksForPlatform warns on a malformed absolute URL instead of throwing", () => {
  const input = "[坏链](http://[invalid)\n\n[好链](https://example.com/ok)";
  const result = tagLinksForPlatform(input, XHS_CONFIG);
  assert.equal(result.warnings.length, 1);
  assert.equal(result.warnings[0]!.code, "MALFORMED_URL");
  assert.equal(result.warnings[0]!.url, "http://[invalid");
  assert.ok(result.markdown.includes("[坏链](http://[invalid)"));
  assert.ok(result.markdown.includes("utm_source=xiaohongshu"));
});

test("tagLinksForPlatform overrides a pre-existing utm_source and keeps other params", () => {
  const result = tagLinksForPlatform(
    "[a](https://example.com/x?utm_source=old&utm_medium=old&keep=1)",
    { ...XHS_CONFIG, campaign: "" },
  );
  const tagged = new URL(result.links[0]!.after);
  assert.equal(tagged.searchParams.get("utm_source"), "xiaohongshu");
  assert.equal(tagged.searchParams.get("utm_medium"), "social");
  assert.equal(tagged.searchParams.get("keep"), "1");
  assert.equal(tagged.searchParams.get("utm_campaign"), null);
  assert.equal((result.markdown.match(/utm_source=/g) ?? []).length, 1);
});

test("per-platform tagging stays local and keeps one WeChat footnote per tagged URL", () => {
  const master = "正文 [链接](https://example.com/post?ref=9) 再次 [链接](https://example.com/post?ref=9)";
  const x = tagLinksForPlatform(master, { source: "x", medium: "social", campaign: "秋季新品" });
  const xhs = tagLinksForPlatform(master, { source: "xiaohongshu", medium: "social", campaign: "秋季新品" });
  assert.equal(master, "正文 [链接](https://example.com/post?ref=9) 再次 [链接](https://example.com/post?ref=9)");
  assert.notEqual(x.markdown, xhs.markdown);
  assert.equal(new URL(x.taggedUrls[0]!).searchParams.get("utm_source"), "x");
  assert.equal(new URL(xhs.taggedUrls[0]!).searchParams.get("utm_source"), "xiaohongshu");

  const state = createFootnoteState();
  renderCompiledInlineWithFootnotes(x.markdown, {}, state);
  assert.equal(state.entries.length, 1);
  assert.equal(state.entries[0]!.url, x.taggedUrls[0]);
});

test("validateUtmPreset rejects unknown platforms and empty source or medium when enabled", () => {
  assert.equal(validateUtmPreset({ platform: "myspace", enabled: true }).ok, false);
  const empty = validateUtmPreset({ platform: "x", enabled: true, source: " ", medium: "social" });
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.code, "UTM_INVALID_CONFIG");
  const off = validateUtmPreset({ platform: "x", enabled: false, source: "", medium: "" });
  assert.equal(off.ok, true);
});

test("UtmPresetStore persists per-platform presets and reports corrupt storage", async () => {
  const storage = new MemoryStorageDriver();
  const store = new UtmPresetStore({ storage, now: () => new Date("2026-12-08T00:00:00.000Z") });
  const defaults = await store.list();
  assert.equal(defaults.length, 8);
  assert.ok(defaults.every((preset) => preset.enabled === false));

  const saved = await store.save({
    platform: "x",
    enabled: true,
    source: "x",
    medium: "social",
    campaign: "秋季新品",
  });
  assert.equal(saved.campaign, "秋季新品");
  assert.equal((await store.get("x")).enabled, true);
  assert.equal((await store.get("douyin")).enabled, false);
  const raw = await storage.readJson<unknown>(UTM_PRESETS_STORAGE_KEY);
  assert.ok(Array.isArray(raw) && raw.length === 1);

  await assert.rejects(
    () => store.save({ platform: "x", enabled: true, source: "", medium: "" }),
    (error: unknown) => error instanceof UtmStoreError && error.code === "INVALID_CONFIG",
  );

  const corrupt = new MemoryStorageDriver();
  await corrupt.writeJson(UTM_PRESETS_STORAGE_KEY, { not: "array" });
  await assert.rejects(
    () => new UtmPresetStore({ storage: corrupt }).list(),
    (error: unknown) => error instanceof UtmStoreError && error.code === "CORRUPT_STORE",
  );
});

test("UTM IPC handlers save, read and preview without mutating the draft", async () => {
  const harness = await makeStudioHarness({
    draftMarkdown: "# 标题\n\n[文档](https://example.com/a?ref=1#top)",
  });
  const saved = expectOk<StudioUtmConfigSaveResponse>(
    await harness.handlers["studio:utm-config-save"]({
      platform: "x",
      enabled: true,
      source: "x",
      medium: "social",
      campaign: "秋季新品",
    }),
  );
  assert.equal(saved.preset.source, "x");

  const got = expectOk<StudioUtmConfigGetResponse>(
    await harness.handlers["studio:utm-config-get"]({ platform: "x" }),
  );
  assert.equal(got.presets[0]?.campaign, "秋季新品");

  const preview = expectOk<StudioUtmPreviewResponse>(
    await harness.handlers["studio:utm-preview"]({ draftId: harness.draftId, platform: "x" }),
  );
  assert.equal(preview.enabled, true);
  assert.equal(preview.links.length, 1);
  assert.ok(preview.links[0]!.after.includes("utm_source=x"));
  assert.equal((await harness.runtime.getDraft(harness.draftId)).markdown, "# 标题\n\n[文档](https://example.com/a?ref=1#top)");

  assert.equal(
    expectError(
      await harness.handlers["studio:utm-config-save"]({
        platform: "x",
        enabled: true,
        source: "",
        medium: "social",
      }),
    ).code,
    "UTM_INVALID_CONFIG",
  );
  assert.equal(
    expectError(await harness.handlers["studio:utm-config-get"]({ platform: "myspace" })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await harness.handlers["studio:utm-preview"]({ platform: "x" })).code,
    "INVALID_PAYLOAD",
  );
});

test("buildCompliantTweet never emits an over-limit payload when the tagged URL is too long", () => {
  const trackedUrl = `https://example.com/${"a".repeat(300)}`;
  assert.ok([...trackedUrl].length > X_TWEET_LIMIT);

  const withBody = buildCompliantTweet({ markdown: "短正文", trackedUrl });
  assert.ok([...withBody.text].length <= X_TWEET_LIMIT);
  assert.equal(withBody.text, "短正文");
  assert.ok(!withBody.text.includes("http"));
  assert.equal(withBody.truncated, true);
  assert.ok(withBody.warnings.some((warning) => warning.code === "TWEET_TRUNCATED"));

  const emptyBody = buildCompliantTweet({ markdown: "", trackedUrl });
  assert.equal([...emptyBody.text].length, X_TWEET_LIMIT);
  assert.ok(emptyBody.text.endsWith("…"));
  assert.equal(emptyBody.truncated, true);

  const longBody = buildCompliantTweet({ markdown: "字".repeat(400), trackedUrl });
  assert.ok([...longBody.text].length <= X_TWEET_LIMIT);
  assert.ok(longBody.text.endsWith("…"));
  assert.equal(longBody.truncated, true);
});

test("UTM preset save preserves utm_term and utm_content across an edit-and-resave round-trip", async () => {
  const harness = await makeStudioHarness({
    draftMarkdown: "# 标题\n\n[文档](https://example.com/a?ref=1)",
  });
  const first = expectOk<StudioUtmConfigSaveResponse>(
    await harness.handlers["studio:utm-config-save"]({
      platform: "xiaohongshu",
      enabled: true,
      source: "xiaohongshu",
      medium: "social",
      campaign: "秋季新品",
      term: "e2e-term",
      content: "e2e-content",
    }),
  );
  assert.equal(first.preset.term, "e2e-term");
  assert.equal(first.preset.content, "e2e-content");

  const loaded = expectOk<StudioUtmConfigGetResponse>(
    await harness.handlers["studio:utm-config-get"]({ platform: "xiaohongshu" }),
  ).presets[0]!;
  assert.equal(loaded.term, "e2e-term");
  assert.equal(loaded.content, "e2e-content");

  // Edit only the campaign and re-save with the loaded term/content, as the panel does.
  const second = expectOk<StudioUtmConfigSaveResponse>(
    await harness.handlers["studio:utm-config-save"]({
      platform: loaded.platform,
      enabled: loaded.enabled,
      source: loaded.source,
      medium: loaded.medium,
      campaign: "冬季活动",
      term: loaded.term,
      content: loaded.content,
    }),
  );
  assert.equal(second.preset.campaign, "冬季活动");
  assert.equal(second.preset.term, "e2e-term");
  assert.equal(second.preset.content, "e2e-content");

  const preview = expectOk<StudioUtmPreviewResponse>(
    await harness.handlers["studio:utm-preview"]({
      draftId: harness.draftId,
      platform: "xiaohongshu",
    }),
  );
  assert.ok(preview.links[0]!.after.includes("utm_term=e2e-term"));
  assert.ok(preview.links[0]!.after.includes("utm_content=e2e-content"));
});

test("Draft-First push and X copy carry the tagged link while the draft stays byte-identical", async () => {
  const original = "# 标题\n\n[文档](https://sspai.com/a?ref=1#top)";
  const written: string[] = [];
  const harness = await makeStudioHarness({
    draftMarkdown: original,
    clipboard: { write: () => {}, writeText: (text) => written.push(text) },
    openExternal: async () => {},
  });
  await harness.handlers["studio:utm-config-save"]({
    platform: "sspai",
    enabled: true,
    source: "sspai",
    medium: "social",
    campaign: "秋季新品",
  });
  const pushed = expectOk<{ mode: string; autoPublish: boolean }>(
    await harness.handlers["studio:push-drafts"]({
      draftId: harness.draftId,
      platform: "sspai",
    }),
  );
  assert.equal(pushed.mode, "drafts");
  assert.equal(pushed.autoPublish, false);
  assert.equal(harness.pushes.length, 1);
  assert.ok(harness.pushes[0]!.markdown.includes("utm_source=sspai"));
  assert.ok(harness.pushes[0]!.markdown.includes("utm_campaign=%E7%A7%8B%E5%AD%A3%E6%96%B0%E5%93%81"));

  await harness.handlers["studio:utm-config-save"]({
    platform: "x",
    enabled: true,
    source: "x",
    medium: "social",
    campaign: "秋季新品",
  });
  expectOk(await harness.handlers["x:copy-compliant-tweet"]({ draftId: harness.draftId }));
  assert.equal(written.length, 1);
  assert.ok(written[0]!.includes("utm_source=x"));
  assert.ok(written[0]!.includes("utm_campaign=%E7%A7%8B%E5%AD%A3%E6%96%B0%E5%93%81"));
  assert.equal((await harness.runtime.getDraft(harness.draftId)).markdown, original);
});

test("newsletter compilation applies UTM to outbound links only when a platform is supplied", async () => {
  const harness = await makeStudioHarness({
    draftMarkdown: "# 标题\n\n[文档](https://example.com/a?ref=1)",
  });
  await harness.handlers["studio:utm-config-save"]({
    platform: "x",
    enabled: true,
    source: "x",
    medium: "social",
    campaign: "秋季新品",
  });
  const tagged = expectOk<{ html: string }>(
    await harness.handlers["studio:newsletter-preview"]({
      draftId: harness.draftId,
      subject: "标题",
      preheader: "",
      theme: "apple",
      utmPlatform: "x",
    }),
  );
  assert.ok(tagged.html.includes("utm_source=x"));
  assert.ok(tagged.html.includes("utm_campaign="));

  const plain = expectOk<{ html: string }>(
    await harness.handlers["studio:newsletter-preview"]({
      draftId: harness.draftId,
      subject: "标题",
      preheader: "",
      theme: "apple",
    }),
  );
  assert.ok(!plain.html.includes("utm_source="));
  assert.equal((await harness.runtime.getDraft(harness.draftId)).markdown, "# 标题\n\n[文档](https://example.com/a?ref=1)");
});
