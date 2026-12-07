import assert from "node:assert/strict";
import test from "node:test";
import {
  CHANNEL_VARIANT_PROFILES,
  CHANNEL_VARIANTS_STORAGE_KEY,
  ChannelVariantError,
  ChannelVariantStore,
  countWeightedChars,
  resolveChannelVariant,
  validateChannelVariant,
} from "../packages/core/src/studio/channel-variants.ts";
import type { ChannelVariant } from "../packages/core/src/studio/channel-variants.ts";
import { MediaDeskRuntime } from "../packages/core/src/facade/media-desk-runtime.ts";
import type { DraftPushInput, DraftPushTransport } from "../packages/core/src/studio/draft-first.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import type {
  StudioVariantResponse,
  StudioVariantSaveResponse,
} from "../apps/desktop/src/shared/ipc-contract.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

test("countWeightedChars counts CJK and emoji as two units", () => {
  assert.equal(countWeightedChars("abc"), 3);
  assert.equal(countWeightedChars("a b"), 3);
  assert.equal(countWeightedChars("中文"), 4);
  assert.equal(countWeightedChars("😀"), 2);
  assert.equal(countWeightedChars("a中"), 3);
});

test("validateChannelVariant enforces X's 280 weighted ceiling", () => {
  assert.equal(CHANNEL_VARIANT_PROFILES.x.title, 280);
  const pass = validateChannelVariant({ platform: "x", title: "中".repeat(140), body: "" });
  assert.equal(pass.ok, true);
  const passTitle = pass.fields.find((field) => field.field === "title");
  assert.equal(passTitle?.used, 280);
  assert.equal(passTitle?.remaining, 0);

  const fail = validateChannelVariant({ platform: "x", title: "中".repeat(141), body: "" });
  assert.equal(fail.ok, false);
  if (fail.ok) return;
  assert.equal(fail.code, "INVALID_VARIANT");
  assert.equal(fail.platform, "x");
  assert.equal(fail.field, "title");
  const failTitle = fail.fields.find((field) => field.field === "title");
  assert.equal(failTitle?.used, 282);
  assert.equal(failTitle?.remaining, -2);
  assert.equal(failTitle?.overLimit, true);
});

test("validateChannelVariant reports field-level over-limit for wechat-mp and xiaohongshu titles", () => {
  const wechat = validateChannelVariant({ platform: "wechat-mp", title: "a".repeat(65), body: "" });
  assert.equal(wechat.ok, false);
  if (!wechat.ok) assert.equal(wechat.field, "title");

  const xhs = validateChannelVariant({ platform: "xiaohongshu", title: "a".repeat(21), body: "" });
  assert.equal(xhs.ok, false);
  if (!xhs.ok) assert.equal(xhs.field, "title");
});

test("validateChannelVariant returns structured INVALID_VARIANT for unknown platforms and non-strings", () => {
  const unknown = validateChannelVariant({ platform: "myspace", title: "x", body: "y" });
  assert.equal(unknown.ok, false);
  if (!unknown.ok) {
    assert.equal(unknown.code, "INVALID_VARIANT");
    assert.equal(unknown.platform, undefined);
    assert.deepEqual(unknown.fields, []);
  }

  const nonString = validateChannelVariant({ platform: "x", title: 42, body: "y" });
  assert.equal(nonString.ok, false);
  if (!nonString.ok) {
    assert.equal(nonString.code, "INVALID_VARIANT");
    assert.equal(nonString.platform, "x");
    assert.deepEqual(nonString.fields, []);
  }
});

test("resolveChannelVariant uses a saved override only when it fits the profile", () => {
  const masterMarkdown = "# 主标题\n\n主正文";
  const variant: ChannelVariant = {
    draftId: "draft_1",
    platform: "x",
    title: "变体",
    body: "变体正文",
    updatedAt: "2026-12-06T00:00:00.000Z",
  };
  const override = resolveChannelVariant({
    platform: "x",
    masterTitle: "主标题",
    masterMarkdown,
    variant,
  });
  assert.deepEqual(override, {
    platform: "x",
    title: "变体",
    markdown: "变体正文",
    source: "variant",
  });

  const rejected = resolveChannelVariant({
    platform: "x",
    masterTitle: "主标题",
    masterMarkdown,
    variant: { ...variant, title: "中".repeat(141) },
  });
  assert.deepEqual(rejected, {
    platform: "x",
    title: "主标题",
    markdown: masterMarkdown,
    source: "master",
  });
  assert.equal(masterMarkdown, "# 主标题\n\n主正文");
});

test("pushDraftToDrafts forwards variant copy and falls back to the exact master text", async () => {
  const pushes: DraftPushInput[] = [];
  const transport: DraftPushTransport = {
    pushToDraftBox: async (input) => {
      pushes.push(input);
      return { remoteDraftId: "remote-1" };
    },
  };
  const storage = new MemoryStorageDriver();
  const variantStore = new ChannelVariantStore({ storage });
  const runtime = new MediaDeskRuntime({ storage, draftTransport: transport, variantStore });

  const variantDraft = await runtime.createDraft({ title: "主标题", markdown: "# 主标题\n\n主正文" });
  await variantStore.save({
    draftId: variantDraft.id,
    platform: "x",
    title: "变体",
    body: "变体正文",
  });
  await runtime.pushDraftToDrafts(variantDraft.id, "x");
  assert.equal(pushes[0]?.title, "变体");
  assert.equal(pushes[0]?.markdown, "变体正文");

  const plainDraft = await runtime.createDraft({ title: "主标题", markdown: "# 主标题\n\n主正文" });
  await runtime.pushDraftToDrafts(plainDraft.id, "x");
  assert.equal(pushes[1]?.title, "主标题");
  assert.equal(pushes[1]?.markdown, "# 主标题\n\n主正文");
});

test("ChannelVariantStore keeps one record per draft and platform, overwriting idempotently", async () => {
  const storage = new MemoryStorageDriver();
  const store = new ChannelVariantStore({ storage });
  await store.save({ draftId: "draft_1", platform: "x", title: "标题", body: "正文" });
  await store.save({ draftId: "draft_1", platform: "xiaohongshu", title: "标题2", body: "正文2" });
  await store.save({ draftId: "draft_1", platform: "x", title: "标题改", body: "正文改" });

  const all = await store.list("draft_1");
  assert.equal(all.length, 2);
  assert.equal(all.find((item) => item.platform === "x")?.title, "标题改");
  const raw = await storage.readJson<ChannelVariant[]>(CHANNEL_VARIANTS_STORAGE_KEY);
  assert.equal(raw?.length, 2);
});

test("ChannelVariantStore.remove deletes only the requested platform", async () => {
  const store = new ChannelVariantStore({ storage: new MemoryStorageDriver() });
  await store.save({ draftId: "draft_1", platform: "x", title: "a", body: "b" });
  await store.save({ draftId: "draft_1", platform: "douyin", title: "c", body: "d" });

  assert.equal(await store.remove("draft_1", "x"), true);
  assert.equal(await store.remove("draft_1", "x"), false);
  assert.deepEqual(
    (await store.list("draft_1")).map((item) => item.platform),
    ["douyin"],
  );
});

test("ChannelVariantStore reports corrupt stores", async () => {
  const storage = new MemoryStorageDriver();
  await storage.writeJson(CHANNEL_VARIANTS_STORAGE_KEY, { not: "array" });
  const store = new ChannelVariantStore({ storage });
  await assert.rejects(
    () => store.list(),
    (error: unknown) => error instanceof ChannelVariantError && error.code === "CORRUPT_STORE",
  );
});

test("variant IPC handlers save, read, remove and validate without touching the transport", async () => {
  const harness = await makeStudioHarness();
  const saved = expectOk<StudioVariantSaveResponse>(
    await harness.handlers["studio:save-variant"]({
      draftId: harness.draftId,
      platform: "wechat-channels",
      title: "变体标题",
      body: "变体正文",
    }),
  );
  assert.equal(saved.variant.title, "变体标题");

  const got = expectOk<StudioVariantResponse>(
    await harness.handlers["studio:get-variant"]({
      draftId: harness.draftId,
      platform: "wechat-channels",
    }),
  );
  assert.equal(got.variant?.body, "变体正文");

  const removed = expectOk<{ removed: boolean }>(
    await harness.handlers["studio:remove-variant"]({
      draftId: harness.draftId,
      platform: "wechat-channels",
    }),
  );
  assert.equal(removed.removed, true);
  const gone = expectOk<StudioVariantResponse>(
    await harness.handlers["studio:get-variant"]({
      draftId: harness.draftId,
      platform: "wechat-channels",
    }),
  );
  assert.equal(gone.variant, null);
  assert.equal(harness.pushes.length, 0);

  assert.equal(
    expectError(
      await harness.handlers["studio:save-variant"]({
        draftId: harness.draftId,
        platform: "xiaohongshu",
        title: "a".repeat(21),
        body: "",
      }),
    ).code,
    "INVALID_VARIANT",
  );
  assert.equal(
    expectError(
      await harness.handlers["studio:save-variant"]({
        draftId: harness.draftId,
        platform: "x",
        title: 1,
        body: "y",
      }),
    ).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await harness.handlers["studio:get-variant"]({ draftId: harness.draftId })).code,
    "INVALID_PAYLOAD",
  );
});

test("studio:push-drafts sends the saved variant copy without auto-publishing", async () => {
  const harness = await makeStudioHarness({ draftMarkdown: "# 主标题\n\n主正文" });
  await harness.handlers["studio:save-variant"]({
    draftId: harness.draftId,
    platform: "wechat-channels",
    title: "变体标题",
    body: "变体正文",
  });
  const pushed = expectOk<{ mode: string; autoPublish: boolean }>(
    await harness.handlers["studio:push-drafts"]({
      draftId: harness.draftId,
      platform: "wechat-channels",
    }),
  );
  assert.equal(pushed.mode, "drafts");
  assert.equal(pushed.autoPublish, false);
  assert.equal(harness.pushes.length, 1);
  assert.equal(harness.pushes[0]?.title, "变体标题");
  assert.equal(harness.pushes[0]?.markdown, "变体正文");
});

test("x:copy-compliant-tweet copies the X variant copy when one is saved", async () => {
  const written: string[] = [];
  const harness = await makeStudioHarness({
    draftMarkdown: "# 主标题\n\n主正文 https://example.com/a",
    clipboard: { write: () => {}, writeText: (text) => written.push(text) },
    openExternal: async () => {},
  });
  await harness.handlers["studio:save-variant"]({
    draftId: harness.draftId,
    platform: "x",
    title: "变体",
    body: "变体正文",
  });
  const data = expectOk<{ text: string }>(
    await harness.handlers["x:copy-compliant-tweet"]({ draftId: harness.draftId }),
  );
  assert.equal(written[0], data.text);
  assert.ok(data.text.includes("变体正文"));
  assert.ok(!data.text.includes("主正文"));
});
