import assert from "node:assert/strict";
import test from "node:test";
import type { StudioWechatInteractiveResponse } from "../apps/desktop/src/shared/ipc-studio-types.ts";
import type { TokenMap } from "../packages/core/src/studio/tokens.ts";
import {
  INTERACTIVE_MAX_SLIDES,
  INTERACTIVE_MAX_BLOCKS,
  INTERACTIVE_MIN_SLIDES,
  buildInteractiveBlocks,
  renderInteractiveBlocks,
  type WechatInteractiveBlock,
} from "../packages/core/src/studio/wechat-interactive.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import {
  PNG_DATA_URL,
  makeStudioHarness,
  type StudioHarness,
} from "./helpers/ipc-studio-harness.ts";

const TOKENS: TokenMap = {
  "--studio-bg": "#ffffff",
  "--studio-fg": "#1d1d1f",
  "--studio-muted": "#6e6e73",
  "--studio-accent": "#007aff",
  "--studio-rule": "#d2d2d7",
  "--studio-quote-bg": "#f5f5f7",
  "--studio-code-bg": "#f5f5f7",
  "--studio-title": "#1d1d1f",
};

const TOKEN_VALUES = new Set(Object.values(TOKENS).map((value) => value.toLowerCase()));
const RGB = /\b(?:rgb|rgba|hsl|hsla)\(/i;
const EVENT_HANDLER = /\son[a-z]+\s*=/i;
const PNG_BYTES = new Uint8Array(Buffer.from(PNG_DATA_URL.split(",")[1]!, "base64"));

function rawHexOutsideTokens(html: string): string[] {
  return (html.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).filter(
    (hex) => !TOKEN_VALUES.has(hex.toLowerCase()),
  );
}

function pngAt(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(PNG_BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

async function assets(harness: StudioHarness, count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const asset = await harness.mediaLibrary.importImage({
      bytes: pngAt(40 + index, 30 + index),
      fileName: `interactive-${index}.png`,
      alt: `素材 ${index + 1}`,
    });
    ids.push(asset.id);
  }
  return ids;
}

function gallery(ids: string[]): WechatInteractiveBlock {
  return {
    kind: "gallery",
    padding: 16,
    radius: 12,
    slides: ids.map((assetId, index) => ({
      assetId,
      src: `data:image/png;base64,QUJD${index}`,
      caption: `图注 ${index + 1}`,
    })),
  };
}

function storageKey(draftId: string): string {
  return `studio/interactive/${draftId.replace(/[^A-Za-z0-9_-]/g, "_")}.json`;
}

test("buildInteractiveBlocks clamps gallery padding/radius and rejects out-of-range slide counts", () => {
  const result = buildInteractiveBlocks([
    {
      kind: "gallery",
      padding: 999,
      radius: -8,
      slides: ["a", "b", "c", "d"].map((assetId, index) => ({
        assetId,
        caption: `  <script>图 ${index + 1}</script>  `,
      })),
    },
  ]);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const draft = result.drafts[0]!;
  assert.equal(draft.kind, "gallery");
  if (draft.kind !== "gallery") return;
  assert.equal(draft.padding, 48);
  assert.equal(draft.radius, 0);
  assert.equal(draft.slides.length, 4);
  assert.deepEqual(draft.slides[0], { assetId: "a", caption: "<script>图 1</script>" });

  for (const slides of [1, INTERACTIVE_MAX_SLIDES + 1]) {
    const bad = buildInteractiveBlocks([
      {
        kind: "gallery",
        slides: Array.from({ length: slides }, (_, index) => ({ assetId: `asset-${index}` })),
      },
    ]);
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.equal(bad.code, "INTERACTIVE_INVALID_BLOCK");
  }

  const notArray = buildInteractiveBlocks({ kind: "reveal", title: "t", body: "b" });
  assert.equal(notArray.ok, false);

  const tooMany = buildInteractiveBlocks(
    Array.from({ length: INTERACTIVE_MAX_BLOCKS + 1 }, () => ({
      kind: "reveal",
      title: "标题",
      body: "正文",
    })),
  );
  assert.equal(tooMany.ok, false);

  const emptyText = buildInteractiveBlocks([{ kind: "popup", title: " ", body: "正文" }]);
  assert.equal(emptyText.ok, false);
});

test("renderInteractiveBlocks is deterministic and emits a scroll-snap gallery with escaped captions", () => {
  const ids = ["a", "b", "c", "d"];
  const block: WechatInteractiveBlock = {
    kind: "gallery",
    padding: 16,
    radius: 12,
    slides: ids.map((assetId, index) => ({
      assetId,
      src: `data:image/png;base64,QUJD${index}`,
      caption: `第<&> ${index + 1}`,
    })),
  };
  const first = renderInteractiveBlocks([block], { theme: "apple", tokens: TOKENS });
  const second = renderInteractiveBlocks([block], { theme: "apple", tokens: TOKENS });
  assert.equal(first, second);

  assert.equal((first.match(/<img\b/g) ?? []).length, 4);
  assert.ok(first.includes("scroll-snap-type:x mandatory"));
  assert.ok(first.includes('data-interactive="slide-gallery"'));
  assert.ok(first.includes("第&lt;&amp;&gt; 1"));
  assert.ok(!first.includes("<script"));
  let previous = -1;
  for (let index = 1; index <= 4; index += 1) {
    const at = first.indexOf(`第&lt;&amp;&gt; ${index}`);
    assert.ok(at > previous, `caption ${index} keeps its order`);
    previous = at;
  }
  assert.ok(!/:root\s*\{/u.test(first), "no bare :root text node is emitted");
  assert.ok(!first.includes("var(--"), "no unresolved CSS variables remain");
  assert.ok(first.includes("color:#6e6e73;"), "captions inline the muted token");
  assert.ok(first.includes("background:#007aff;"), "dots inline the accent token");
  assert.deepEqual(rawHexOutsideTokens(first), [], "every hex is a resolved token value");
  assert.equal(RGB.test(first), false);
});

test("click-reveal and tap-popup emit script-free SMIL SVG with token colours and escaped text", () => {
  const reveal: WechatInteractiveBlock = {
    kind: "reveal",
    title: '<script>alert("x")</script>',
    body: "隐藏正文 <b>加粗</b>\n第二行",
  };
  const popup: WechatInteractiveBlock = {
    kind: "popup",
    title: "弹窗标题",
    body: "弹窗内容",
  };
  const html = renderInteractiveBlocks([reveal, popup], { theme: "ink", tokens: TOKENS });

  assert.ok(html.includes('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(html.includes('begin="click"'));
  assert.ok(html.includes('data-interactive="click-reveal"'));
  assert.ok(html.includes('data-interactive="tap-popup"'));
  assert.ok(!html.includes("<script"));
  assert.ok(!EVENT_HANDLER.test(html));
  assert.ok(!/javascript:/i.test(html));
  assert.ok(html.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"));
  assert.ok(html.includes("&lt;b&gt;加粗&lt;/b&gt;"));

  assert.ok(!/:root\s*\{/u.test(html), "no bare :root text node is emitted");
  assert.ok(!html.includes("var(--"), "no unresolved CSS variables remain");
  assert.ok(html.includes('fill="#1d1d1f"'), "fg/title tokens inline as concrete hex");
  assert.ok(html.includes('fill="#007aff"'), "accent token inlines as concrete hex");
  assert.ok(html.includes('fill="#f5f5f7"'), "quote background token inlines as concrete hex");
  assert.ok(html.includes('fill="#ffffff"'), "popup background token inlines as concrete hex");
  assert.ok(html.includes('stroke="#d2d2d7"'), "rule token inlines as concrete hex");
  assert.deepEqual(rawHexOutsideTokens(html), [], "every hex is a resolved token value");
  assert.equal(RGB.test(html), false);
});

test("studio:wechat-interactive persists blocks per draft and loads them back", async () => {
  const harness = await makeStudioHarness({ withMediaLibrary: true });
  const ids = await assets(harness, 2);
  const payload = {
    draftId: harness.draftId,
    action: "save",
    blocks: [
      { kind: "gallery", slides: ids.map((assetId) => ({ assetId, caption: "图注" })) },
      { kind: "reveal", title: "点击展开", body: "隐藏的正文内容" },
    ],
  };
  const saved = expectOk<StudioWechatInteractiveResponse>(
    await harness.handlers["studio:wechat-interactive"](payload),
  );
  assert.equal(saved.draftId, harness.draftId);
  assert.equal(saved.blocks.length, 2);
  const savedGallery = saved.blocks[0]!;
  assert.equal(savedGallery.kind, "gallery");
  if (savedGallery.kind === "gallery") {
    assert.equal(savedGallery.slides.length, INTERACTIVE_MIN_SLIDES);
    assert.ok(savedGallery.slides[0]!.previewDataUrl.startsWith("file://"));
  }

  const raw = await harness.storage.readJson(storageKey(harness.draftId));
  assert.ok(Array.isArray(raw));
  assert.equal((raw as unknown[]).length, 2);

  const loaded = expectOk<StudioWechatInteractiveResponse>(
    await harness.handlers["studio:wechat-interactive"]({
      draftId: harness.draftId,
      action: "load",
    }),
  );
  assert.equal(loaded.blocks.length, 2);
  assert.equal(loaded.blocks[1]!.kind, "reveal");

  const other = expectOk<StudioWechatInteractiveResponse>(
    await harness.handlers["studio:wechat-interactive"]({ draftId: "draft_other" }),
  );
  assert.deepEqual(other.blocks, []);
  assert.equal(harness.pushes.length, 0);
});

test("unknown assets return INTERACTIVE_ASSET_MISSING without writing state", async () => {
  const harness = await makeStudioHarness({ withMediaLibrary: true });
  const key = storageKey(harness.draftId);
  const missing = await harness.handlers["studio:wechat-interactive"]({
    draftId: harness.draftId,
    action: "save",
    blocks: [
      {
        kind: "gallery",
        slides: [{ assetId: "A".repeat(64) }, { assetId: "B".repeat(64) }],
      },
    ],
  });
  assert.equal(expectError(missing).code, "INTERACTIVE_ASSET_MISSING");
  assert.equal(await harness.storage.readJson(key), null);

  const malformed = await harness.handlers["studio:wechat-interactive"]({
    draftId: harness.draftId,
    action: "save",
    blocks: [{ kind: "gallery", slides: [{ assetId: "only-one" }] }],
  });
  assert.equal(expectError(malformed).code, "INTERACTIVE_INVALID_BLOCK");
  assert.equal(await harness.storage.readJson(key), null);

  const badPayload = await harness.handlers["studio:wechat-interactive"]("nope");
  assert.equal(expectError(badPayload).code, "INVALID_PAYLOAD");
  assert.equal(harness.pushes.length, 0);
});

test("compileWechatHtml appends interactive sections after the body and keeps markdown untouched", async () => {
  const harness = await makeStudioHarness({ withMediaLibrary: true });
  const ids = await assets(harness, 2);
  const interactive = [
    { kind: "gallery", slides: ids.map((assetId) => ({ assetId })) },
    { kind: "reveal", title: "点击展开", body: "隐藏正文" },
  ];
  expectOk(
    await harness.handlers["studio:wechat-interactive"]({
      draftId: harness.draftId,
      action: "save",
      blocks: interactive,
    }),
  );
  const before = await harness.runtime.getDraft(harness.draftId);

  const rendered = expectOk<{ html: string }>(
    await harness.handlers["studio:wechat-theme"]({
      markdown: before.markdown,
      title: before.title,
      theme: "apple",
      interactive,
    }),
  );
  const galleryAt = rendered.html.indexOf('data-interactive="slide-gallery"');
  const revealAt = rendered.html.indexOf('data-interactive="click-reveal"');
  assert.ok(galleryAt > 0);
  assert.ok(revealAt > galleryAt, "sections keep composer order");
  assert.ok(rendered.html.indexOf("原始正文") < galleryAt, "interactive follows the body");
  assert.ok(rendered.html.includes('begin="click"'));
  assert.ok(!rendered.html.includes("<script"));

  const plain = expectOk<{ html: string }>(
    await harness.handlers["studio:wechat-theme"]({
      markdown: before.markdown,
      title: before.title,
      theme: "apple",
    }),
  );
  assert.ok(!plain.html.includes("wechat-interactive"));

  const after = await harness.runtime.getDraft(harness.draftId);
  assert.equal(after.markdown, before.markdown);
  assert.equal(harness.pushes.length, 0);
});
