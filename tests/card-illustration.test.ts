import assert from "node:assert/strict";
import test from "node:test";
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  buildCardPages,
  renderCardHtmlPages,
  renderCardPageHtml,
} from "../packages/core/src/studio/card-renderer.ts";
import {
  CARD_ILLUSTRATION_CSS,
  CARD_ILLUSTRATION_LABELS,
  detectCardIllustrationKind,
  measureCoverTypography,
  planCardCoverIllustration,
  renderCardIllustration,
  type CardIllustrationKind,
} from "../packages/core/src/studio/card-illustration.ts";
import type { TokenMap } from "../packages/core/src/studio/tokens.ts";

const TOKENS: TokenMap = {
  "--studio-bg": "#ffffff",
  "--studio-fg": "#1d1d1f",
  "--studio-muted": "#6e6e73",
  "--studio-accent": "#0095ff",
  "--studio-rule": "#d2d2d7",
  "--studio-quote-bg": "#f5f5f7",
  "--studio-code-bg": "#f2f2f7",
  "--studio-title": "#1d1d1f",
};

const KINDS: CardIllustrationKind[] = [
  "park-walking",
  "rainy-cycling",
  "skydiving",
  "tech",
  "generic",
];

function illustrationMarkup(html: string): string {
  const start = html.indexOf('<div class="card-illustration"');
  assert.ok(start >= 0, "expected an embedded card illustration");
  const end = html.indexOf("</div>", start);
  assert.ok(end > start);
  return html.slice(start, end + 6);
}

test("detectCardIllustrationKind distinguishes the five editorial scenes", () => {
  assert.equal(detectCardIllustrationKind("周末在公园散步，把一小时过成小旅行"), "park-walking");
  assert.equal(detectCardIllustrationKind("雨天骑行指南：慢一点，更安全"), "rainy-cycling");
  assert.equal(detectCardIllustrationKind("第一次高空跳伞是什么体验"), "skydiving");
  assert.equal(detectCardIllustrationKind("用 AI 编程工具重构工作流"), "tech");
  assert.equal(detectCardIllustrationKind("一碗热汤的日常"), "generic");
  assert.equal(detectCardIllustrationKind("A quiet morning walk in the park"), "park-walking");
  assert.equal(detectCardIllustrationKind("Rainy day city cycling notes"), "rainy-cycling");
  assert.equal(detectCardIllustrationKind("Skydiving over the coast"), "skydiving");
});

test("each topic renders a distinct, self-contained inline SVG scene", () => {
  const seen = new Set<string>();
  for (const kind of KINDS) {
    const svg = renderCardIllustration(kind);
    assert.ok(svg.startsWith("<svg "), kind);
    assert.ok(svg.endsWith("</svg>"), kind);
    assert.ok(svg.includes('viewBox="0 0 960 560"'), kind);
    assert.ok(svg.includes('aria-hidden="true"'), kind);
    assert.ok(svg.includes("ci-accent"), kind);
    assert.ok(!svg.includes("<script"), kind);
    assert.ok(!svg.includes("<image"), kind);
    assert.ok(!svg.includes("xmlns"), kind);
    assert.ok(!/https?:\/\//i.test(svg), kind);
    assert.ok(!/\b(?:xlink:)?href=/i.test(svg), kind);
    assert.ok(!/fill="#[0-9a-f]{3,8}"/i.test(svg), kind);
    assert.ok(!/stroke="#[0-9a-f]{3,8}"/i.test(svg), kind);
    assert.ok(svg.length > 2500, `${kind} should be a detailed illustration`);
    seen.add(svg);
  }
  assert.equal(seen.size, KINDS.length);
  for (const kind of KINDS) {
    assert.ok(CARD_ILLUSTRATION_LABELS[kind].length > 0);
  }
});

test("automatic illustration appears on the cover only when no manual photos exist", () => {
  const markdown = "# 周末在公园散步\n\n周末不想走远，就去公园走一走。";
  const pages = buildCardPages({ markdown, title: "周末在公园散步" });
  assert.equal(pages[0]!.kind, "cover");
  assert.equal(pages[0]!.illustration?.kind, "park-walking");
  assert.ok((pages[0]!.illustration?.height ?? 0) >= 360);
  for (const page of pages.slice(1)) {
    assert.equal(page.illustration, undefined);
  }

  const photographed = buildCardPages({
    markdown: "# 周末在公园散步\n\n![公园照片](asset://photo)\n\n图一｜湖边",
    title: "周末在公园散步",
  });
  assert.equal(photographed[0]!.illustration, undefined);
  const css = new Map([["asset://photo", "data:image/png;base64,AAAA"]]);
  const html = renderCardPageHtml(photographed[0]!, {
    total: photographed.length,
    theme: "apple",
    tokens: TOKENS,
  });
  assert.ok(!html.includes('class="card-illustration"'));
  assert.ok(!html.includes("data-illustration"));
  const bodyHtml = renderCardHtmlPages(photographed, {
    theme: "apple",
    tokens: TOKENS,
    imageSources: css as ReadonlyMap<string, string>,
  }).join("");
  assert.ok(bodyHtml.includes('<img class="card-photo"'));
  assert.ok(bodyHtml.includes("data:image/png;base64,AAAA"));
});

test("manual photo syntax inside a fenced code block does not block the illustration", () => {
  const markdown = ["# AI 写作工具", "", "```md", "![示例](asset://not-a-photo)", "```"].join("\n");
  const pages = buildCardPages({ markdown, title: "AI 写作工具" });
  assert.equal(pages[0]!.illustration?.kind, "tech");
});

test("cover illustration composes with title and subtitle and follows page scale", () => {
  for (const scale of [1, 2] as const) {
    const pages = buildCardPages({
      markdown: "# 雨天骑行\n\n雨天骑车要放慢速度。",
      title: "雨天骑行的三个安全细节",
      subtitle: "写给每天骑车通勤的人",
      scale,
    });
    const cover = pages[0]!;
    assert.equal(cover.width, CARD_WIDTH * scale);
    assert.equal(cover.height, CARD_HEIGHT * scale);
    assert.equal(cover.illustration?.kind, "rainy-cycling");
    const html = renderCardPageHtml(cover, {
      total: pages.length,
      theme: "paper",
      tokens: TOKENS,
    });
    assert.ok(html.includes("card-cover--illustrated"));
    assert.ok(html.includes('data-illustration="rainy-cycling"'));
    assert.ok(html.includes('role="img"'));
    assert.ok(html.includes("雨天骑行的三个安全细节"));
    assert.ok(html.includes("写给每天骑车通勤的人"));
    assert.ok(html.includes("studio-theme-paper"));
    const height = cover.illustration!.height * scale;
    assert.ok(html.includes(`style="height:${height}px"`));
    assert.ok(html.includes("width: 1080px") || scale === 2);
    assert.ok(html.includes(`width: ${1080 * scale}px`));
    assert.ok(html.includes(`height: ${1440 * scale}px`));
  }
});

test("typography shrinks for long titles and skips the illustration when no room remains", () => {
  const short = measureCoverTypography("周末散步", "三条路线");
  const long = measureCoverTypography("周末散步".repeat(18), "一篇很长的副标题".repeat(10));
  assert.ok(short.titleSize > long.titleSize);
  assert.ok(short.subtitleSize > long.subtitleSize);
  assert.ok(long.titleLines > short.titleLines);
  const hugeType = measureCoverTypography(
    "这是一篇标题特别特别长的文章用来验证不会裁切".repeat(16),
    "副标题内容也很长需要完整显示而不能被截断".repeat(14),
  );
  assert.ok(hugeType.titleHeight + hugeType.subtitleHeight <= 1180);

  const hugeTitle = "这是一篇标题特别特别长的文章用来验证不会裁切".repeat(16);
  const hugeSubtitle = "副标题内容也很长需要完整显示而不能被截断".repeat(14);
  const pages = buildCardPages({
    markdown: "# 长标题\n\n正文内容",
    title: hugeTitle,
    subtitle: hugeSubtitle,
  });
  assert.equal(pages[0]!.illustration, undefined);
  const html = renderCardPageHtml(pages[0]!, {
    total: pages.length,
    theme: "apple",
    tokens: TOKENS,
  });
  assert.ok(html.includes(hugeTitle));
  assert.ok(html.includes(hugeSubtitle));
  assert.ok(!html.includes('class="card-illustration"'));
  assert.ok(!html.includes("text-overflow: ellipsis"));
  assert.ok(!html.includes("-webkit-line-clamp"));
  assert.ok(CARD_ILLUSTRATION_CSS.includes("overflow-wrap:anywhere"));
  assert.ok(CARD_ILLUSTRATION_CSS.includes("text-wrap:balance"));

  const typography = measureCoverTypography("中等长度的标题".repeat(4), undefined);
  const occupied = typography.titleHeight + 24;
  const plan = planCardCoverIllustration({
    markdown: "内容",
    title: "中等长度的标题".repeat(4),
    hasPhoto: false,
  });
  assert.ok(plan);
  assert.ok(plan!.height <= Math.min(540, CARD_HEIGHT - 112 - 88 - occupied));
  assert.ok(plan!.height >= 360);
});

test("body page boundaries and explicit blocks stay untouched by the cover illustration", () => {
  const markdown = [
    "# 标题",
    "",
    "a".repeat(200),
    "",
    "---",
    "",
    "## 第二",
    "",
    "b".repeat(200),
  ].join("\n");
  const pages = buildCardPages({ markdown, title: "卡片标题" });
  assert.equal(pages.length, 3);
  assert.equal(pages[0]!.kind, "cover");
  assert.equal(pages[0]!.blocks.length, 0);
  assert.ok(pages[0]!.illustration);
  assert.deepEqual(
    pages[1]!.blocks.map((block) => block.type),
    ["heading", "paragraph", "divider"],
  );
  assert.deepEqual(
    pages[2]!.blocks.map((block) => block.type),
    ["heading", "paragraph"],
  );
  for (const page of pages.slice(1)) {
    assert.equal(page.kind, "body");
    assert.equal(page.illustration, undefined);
    assert.equal(page.width, CARD_WIDTH);
    assert.equal(page.height, CARD_HEIGHT);
  }
});

test("preview and export rendering produce identical illustrated HTML for every theme", () => {
  const pages = buildCardPages({
    markdown: "# 第一次高空跳伞\n\n离开舱门之前，先学会呼吸。",
    title: "第一次高空跳伞是什么体验",
    subtitle: "从紧张到自由的 60 秒",
  });
  for (const theme of ["apple", "paper", "ink"] as const) {
    const options = { theme, tokens: TOKENS };
    const preview = renderCardHtmlPages(pages, options)[0]!;
    const exportHtml = renderCardPageHtml(pages[0]!, { ...options, total: pages.length });
    assert.equal(preview, exportHtml);
    assert.equal(renderCardHtmlPages(pages, options)[0], preview);
    assert.ok(preview.includes('data-illustration="skydiving"'));
    assert.ok(preview.includes("第一次高空跳伞是什么体验"));
    assert.ok(preview.includes("从紧张到自由的 60 秒"));
    const illustration = illustrationMarkup(preview);
    assert.ok(illustration.includes("viewBox=\"0 0 960 560\""));
    assert.ok(!/https?:\/\//i.test(preview));
    assert.ok(!preview.includes("<script"));
    assert.ok(!preview.includes("<link"));
    assert.ok(preview.includes("default-src 'none'"));
  }
});

test("generic illustrations stay tasteful and topic labels are distinct", () => {
  const pages = buildCardPages({
    markdown: "# 一碗热汤的日常\n\n慢慢熬，才有味道。",
    title: "一碗热汤的日常",
  });
  assert.equal(pages[0]!.illustration?.kind, "generic");
  const html = renderCardPageHtml(pages[0]!, {
    total: pages.length,
    theme: "ink",
    tokens: TOKENS,
  });
  assert.ok(html.includes('data-illustration="generic"'));
  assert.ok(html.includes(CARD_ILLUSTRATION_LABELS.generic));
  const labels = new Set(KINDS.map((kind) => CARD_ILLUSTRATION_LABELS[kind]));
  assert.equal(labels.size, KINDS.length);
});
