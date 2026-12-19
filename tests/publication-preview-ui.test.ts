import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  estimateReadingStats,
  extractXhsNotePreview,
  wechatHtmlStartsWithTitle,
} from "../apps/desktop/src/renderer-react/components/workshop/xhs-note-extract.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const WORKSHOP = path.join(ROOT, "apps/desktop/src/renderer-react/components/workshop");
const PREVIEW_CSS = path.join(ROOT, "apps/desktop/src/renderer-react/styles/publication-preview.css");

const RAW_COLOR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/i;

test("extractXhsNotePreview uses real title, cleaned prose, and real hashtags without fabricating data", () => {
  const result = extractXhsNotePreview({
    title: "三步做完早间复盘",
    markdown: [
      "# 三步做完早间复盘",
      "",
      "每天只花 **10 分钟**，把待办缩到 3 件事。",
      "",
      "![封面](asset://cover-1)",
      "",
      "---",
      "",
      "- 第一步：清掉昨天残留",
      "- 第二步：定一个必做项 #效率 #日常复盘",
      "",
      "#效率 #笔记术",
    ].join("\n"),
  });

  assert.equal(result.title, "三步做完早间复盘");
  assert.deepEqual(result.paragraphs, [
    "每天只花 10 分钟，把待办缩到 3 件事。",
    "• 第一步：清掉昨天残留",
    "• 第二步：定一个必做项",
  ]);
  assert.deepEqual(result.tags, ["效率", "日常复盘", "笔记术"]);
  assert.ok(result.charCount > 20);
});

test("extractXhsNotePreview respects saved variant overrides and emits empty tags when none exist", () => {
  const result = extractXhsNotePreview({
    title: "主稿标题",
    markdown: "主稿正文 #旧标签",
    variantTitle: "小红书专属标题",
    variantBody: "纯正文没有标签。",
  });

  assert.equal(result.title, "小红书专属标题");
  assert.deepEqual(result.paragraphs, ["纯正文没有标签。"]);
  assert.deepEqual(result.tags, []);
});

test("estimateReadingStats and wechatHtmlStartsWithTitle stay factual and avoid duplicate titles", () => {
  const stats = estimateReadingStats("这是一段真实正文内容，用来计算字数和预计阅读时间。", "文章标题");
  assert.ok(stats.charCount >= 20);
  assert.equal(stats.minutes, 1);

  assert.equal(wechatHtmlStartsWithTitle("<section><h1>文章标题</h1><p>正文</p></section>", "文章标题"), true);
  assert.equal(wechatHtmlStartsWithTitle("<section><h2>小节</h2><p>正文</p></section>", "文章标题"), false);
  assert.equal(wechatHtmlStartsWithTitle("", "文章标题"), false);
});

test("publication preview components preserve IDs, stay token-only, under 400 LOC, and never fabricate author stats", () => {
  const files = [
    path.join(WORKSHOP, "PublicationPreview.tsx"),
    path.join(WORKSHOP, "PublicationPreviewBar.tsx"),
    path.join(WORKSHOP, "CardArtworkStage.tsx"),
    path.join(WORKSHOP, "SanitizedWechatHtml.tsx"),
    path.join(WORKSHOP, "xhs-note-extract.ts"),
  ];
  const combined = files.map((file) => fs.readFileSync(file, "utf8")).join("\n");

  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    const lines = source.split("\n").length;
    assert.ok(lines <= 400, `${path.basename(file)} exceeds 400 LOC (${lines})`);
    assert.equal(RAW_COLOR.test(source), false, `${path.basename(file)} contains raw color`);
    assert.equal(/\bstyle=\{\{/.test(source), false, `${path.basename(file)} uses inline style`);
  }

  for (const id of [
    "publication-preview",
    "preview-platform-selector",
    "btn-preview-platform-",
    "preview-theme-select",
    "btn-mode-preview",
    "btn-mode-edit",
    "pub-wechat-article",
    "btn-preview-prev-page",
    "btn-preview-next-page",
    "pub-card-image",
    "preview-page-indicator",
    "btn-preview-copy-rich",
    "btn-preview-copy-html",
    "btn-preview-export-png",
    "btn-preview-export-zip",
    "btn-preview-open-export",
    "btn-preview-open-studio",
    "btn-preview-save",
  ]) {
    assert.ok(combined.includes(id), `preview UI missing control identifier ${id}`);
  }

  for (const fabricated of ["小红薯", "粉丝", "点赞", "收藏数", "IP 属地", "发布于", "阅读 10万"]) {
    assert.equal(combined.includes(fabricated), false, `preview UI must not fabricate ${fabricated}`);
  }

  const css = fs.readFileSync(PREVIEW_CSS, "utf8");
  assert.equal(RAW_COLOR.test(css), false, "publication-preview.css contains raw color");
  assert.ok(css.includes("@container (max-width: 520px)"), "narrow-screen action bar query required");
  assert.ok(css.includes("677px"), "WeChat native 677px reading column required");
});
