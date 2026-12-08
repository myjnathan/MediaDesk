// The seven local actions an automation rule may chain. Executors only touch
// on-device artifacts: style/title checks and the WeChat compile are pure,
// cards go through the same capture-plus-素材库 path as the studio panels, and
// scheduling only calls the queue store (never a push/publish transport).
import { decodePngDataUrl } from "../studio/export.ts";
import {
  buildCodeCard,
  parseCodeCardSelection,
  renderCodeCardHtml,
} from "../studio/code-card.ts";
import { buildWechatCover, renderWechatCoverHtml } from "../studio/cover.ts";
import { parseMarkdown } from "../studio/markdown.ts";
import { buildQuoteCard, renderQuoteCardHtml } from "../studio/quote-card.ts";
import { runStyleCheck } from "../studio/style-check.ts";
import { analyzeTitle } from "../studio/title-score.ts";
import type { StudioTheme, TokenMap } from "../studio/tokens.ts";
import type { DraftTargetPlatform } from "../studio/draft-first.ts";
import { compileWechatHtml } from "../studio/wechat-theme.ts";
import type {
  AutomationActionExecutor,
  AutomationDraftContext,
  AutomationExecutorResult,
} from "./types.ts";
import type { AutomationExecutorRegistry } from "./engine.ts";

export interface AutomationCardPage {
  index: number;
  width: number;
  height: number;
}

export type AutomationCardCapture = (
  html: string,
  page: AutomationCardPage,
) => Promise<string>;

export interface AutomationMediaSink {
  listAssets(): Promise<ReadonlyArray<{ id: string }>>;
  importImage(input: {
    bytes: Uint8Array;
    fileName: string;
    folder?: string;
    tags?: string[];
    alt?: string;
  }): Promise<{ id: string; fileName: string }>;
}

export interface AutomationScheduleSink {
  queueNextSlot(input: {
    draftId: string;
    platform: DraftTargetPlatform;
  }): Promise<{ item: { id: string; plannedAt: string | null; status: string } }>;
}

export interface AutomationExecutorOptions {
  loadTokens: (theme: StudioTheme) => TokenMap;
  captureCardHtml?: AutomationCardCapture;
  mediaLibrary?: AutomationMediaSink;
  scheduleQueue?: AutomationScheduleSink;
  theme?: StudioTheme;
}

function okResult(detail: string, data?: Record<string, unknown>): AutomationExecutorResult {
  const result: AutomationExecutorResult = { ok: true, detail };
  if (data !== undefined) result.data = data;
  return result;
}

function failed(detail: string): AutomationExecutorResult {
  return { ok: false, detail };
}

const SENTENCE_END = /[。！？!?…]/u;

function firstSentence(value: string): string {
  const text = value.trim();
  const end = SENTENCE_END.exec(text);
  const sentence = end ? text.slice(0, (end.index ?? 0) + 1) : text;
  return sentence.trim().slice(0, 140);
}

function quoteTextForCard(context: AutomationDraftContext): string {
  const blocks = parseMarkdown(context.markdown);
  for (const block of blocks) {
    if (block.type === "quote" && block.text.trim().length > 0) return firstSentence(block.text);
  }
  for (const block of blocks) {
    if (block.type === "paragraph" && block.text.trim().length > 0) return firstSentence(block.text);
  }
  return firstSentence(context.title);
}

function firstCodeSelection(markdown: string) {
  const block = parseMarkdown(markdown).find((item) => item.type === "code");
  if (!block || block.type !== "code") return null;
  return parseCodeCardSelection(`\`\`\`${block.lang ?? ""}\n${block.text}\n\`\`\``);
}

async function captureAndImport(
  options: AutomationExecutorOptions,
  input: {
    html: string;
    page: AutomationCardPage;
    fileName: string;
    folder: string;
    tags: string[];
    alt: string;
  },
): Promise<AutomationExecutorResult> {
  if (!options.captureCardHtml) return failed("当前环境无法截图，卡片没有生成");
  if (!options.mediaLibrary) return failed("素材库不可用，卡片没有保存");
  const dataUrl = await options.captureCardHtml(input.html, input.page);
  const bytes = decodePngDataUrl(dataUrl);
  const before = await options.mediaLibrary.listAssets();
  const asset = await options.mediaLibrary.importImage({
    bytes,
    fileName: input.fileName,
    folder: input.folder,
    tags: input.tags,
    alt: input.alt,
  });
  return okResult(`已存入素材库：${asset.fileName}`, {
    assetId: asset.id,
    fileName: asset.fileName,
    deduped: before.some((item) => item.id === asset.id),
  });
}

export function createLocalActionExecutors(
  options: AutomationExecutorOptions,
): AutomationExecutorRegistry {
  const theme = options.theme ?? "apple";

  const styleCheck: AutomationActionExecutor = async (context) => {
    const report = runStyleCheck(context.markdown);
    return okResult(`文风检查发现 ${report.findings.length} 处提示`, {
      findings: report.findings.length,
      stats: report.stats,
    });
  };

  const titleScore: AutomationActionExecutor = async (context) => {
    const analyzed = analyzeTitle(context.title);
    if (!analyzed.ok) return failed(analyzed.message);
    return okResult(`标题评分 ${analyzed.report.score} 分`, {
      score: analyzed.report.score,
      suggestions: analyzed.report.suggestions.length,
    });
  };

  const wechatPreview: AutomationActionExecutor = async (context) => {
    const compiled = compileWechatHtml({
      markdown: context.markdown,
      ...(context.title.length > 0 ? { title: context.title } : {}),
      theme,
      tokens: options.loadTokens(theme),
    });
    return okResult("已编译公众号预览", {
      blocks: compiled.blocks.length,
      warnings: compiled.warnings.length,
      htmlLength: compiled.html.length,
    });
  };

  const quoteCard: AutomationActionExecutor = async (context) => {
    const text = quoteTextForCard(context);
    if (text.length === 0) return failed("草稿中没有可用的金句");
    const built = buildQuoteCard({ text, ratio: "xhs", theme, align: "center" });
    if (!built.ok) return failed(built.message);
    const card = built.card;
    const html = renderQuoteCardHtml(card, { theme, tokens: options.loadTokens(theme) });
    return captureAndImport(options, {
      html,
      page: { index: 0, width: card.width, height: card.height },
      fileName: `quote-xhs-${card.width}x${card.height}.png`,
      folder: "金句卡片",
      tags: ["金句", "xhs", "自动化"],
      alt: card.attribution.length > 0 ? card.attribution : "金句卡片",
    });
  };

  const cover: AutomationActionExecutor = async (context) => {
    const built = buildWechatCover({
      title: context.title,
      align: "left",
      theme,
      focus: { x: 0.5, y: 0.5 },
    });
    if (!built.ok) return failed(built.message);
    const spec = built.cover.ratios.hero;
    const html = renderWechatCoverHtml(built.cover, "hero", {
      theme,
      tokens: options.loadTokens(theme),
    });
    return captureAndImport(options, {
      html,
      page: { index: 0, width: spec.width, height: spec.height },
      fileName: `wechat-cover-hero-${spec.width}x${spec.height}.png`,
      folder: "公众号封面",
      tags: ["封面", "hero", "自动化"],
      alt: context.title,
    });
  };

  const codeCard: AutomationActionExecutor = async (context) => {
    const selection = firstCodeSelection(context.markdown);
    if (!selection) return failed("草稿中没有代码块");
    const built = buildCodeCard({
      code: selection.code,
      language: selection.language,
      ratio: "medium",
      theme,
      lineNumbers: true,
      filename: selection.filename,
    });
    if (!built.ok) return failed(built.message);
    const card = built.card;
    const html = renderCodeCardHtml(card, { theme, tokens: options.loadTokens(theme) });
    return captureAndImport(options, {
      html,
      page: { index: 0, width: card.width, height: card.height },
      fileName: `code-${selection.language}-${card.width}x${card.height}.png`,
      folder: "代码卡片",
      tags: ["代码", selection.language, "自动化"],
      alt: selection.filename,
    });
  };

  const queueSchedule: AutomationActionExecutor = async (context) => {
    if (!context.platform) return failed("草稿未关联平台，无法排入队列");
    if (!options.scheduleQueue) return failed("队列服务不可用，未排入任何时段");
    const result = await options.scheduleQueue.queueNextSlot({
      draftId: context.draftId,
      platform: context.platform,
    });
    if (result.item.status !== "scheduled") {
      return failed(`队列返回了意外状态：${result.item.status}`);
    }
    return okResult(`已排入下一个空队列时段`, {
      scheduleId: result.item.id,
      plannedAt: result.item.plannedAt,
      status: result.item.status,
    });
  };

  return {
    "style-check": styleCheck,
    "title-score": titleScore,
    "wechat-preview": wechatPreview,
    "quote-card": quoteCard,
    cover,
    "code-card": codeCard,
    "queue-schedule": queueSchedule,
  };
}
