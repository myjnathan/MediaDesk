// Main-process multimodal host: manages `<dataDir>/agent-previews/` cache with
// LRU eviction, resolves BYOK AI image candidates, renders local cards/covers/
// storyboards, and hydrates untainted dataUrls for transient IPC responses.

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import zlib from "node:zlib";
import type { PiAgentProgressEvent } from "../../../../packages/core/src/agent/pi-agent-runtime.ts";
import type {
  AgentAttachment,
  AgentImageAttachment,
  AgentStoryboardAttachment,
  AgentStoryboardSlide,
  MediaDeskMultimodalHost,
} from "../../../../packages/core/src/agent/multimodal-tools.ts";
import {
  defaultImageModelForProtocol,
  generateAiImageWithCascade,
  inferImageProtocol,
  type ImageProviderCandidate,
} from "../../../../packages/core/src/media/ai-image-client.ts";
import { parseImageMeta } from "../../../../packages/core/src/media/image-meta.ts";
import { buildCardPages, renderCardHtmlPages } from "../../../../packages/core/src/studio/card-renderer.ts";
import { buildWechatCover, coverRatioOrder, renderWechatCoverHtml, type CoverSourceImage } from "../../../../packages/core/src/studio/cover.ts";
import { buildCardFileNames, decodePngDataUrl, slugifyFileName } from "../../../../packages/core/src/studio/export.ts";
import type { StudioTheme, TokenMap } from "../../../../packages/core/src/studio/tokens.ts";
import type { DesktopIpcDependencies } from "./ipc-types.ts";
import { getProviderSecret, listLlmProviders } from "./llm-provider-store.ts";
import { defaultRendererDir, isRecord, loadThemeTokens, type CardCaptureFn } from "./studio-support.ts";

export const AGENT_PREVIEWS_DIRNAME = "agent-previews";
export const MAX_AGENT_PREVIEW_FILES = 100;
export const MAX_IPC_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_IPC_ATTACHMENTS = 12;

const MONID_KEY_ID = "monid_api_key";
const IMAGE_MODEL_HINT = /image|flux|kolors|dall-e|imagen|sdxl|stable-diffusion|midjourney/i;

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, body: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 4, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, crcBuf]);
}

function createHeadlessFallbackPng(seed: string): Uint8Array {
  const digest = crypto.createHash("sha256").update(seed).digest();
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const idat = zlib.deflateSync(Buffer.from([0, digest[0]!, digest[1]!, digest[2]!]));
  return new Uint8Array(Buffer.concat([sig, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", Buffer.alloc(0))]));
}

const resolvePreviewDir = (dataDir: string | undefined): string =>
  path.resolve(dataDir ?? os.tmpdir(), AGENT_PREVIEWS_DIRNAME);

const extForMime = (mime: "image/png" | "image/jpeg" | "image/webp"): string =>
  mime === "image/jpeg" ? ".jpg" : mime === "image/webp" ? ".webp" : ".png";

async function prunePreviewDir(dir: string): Promise<void> {
  try {
    const names = await fs.promises.readdir(dir);
    if (names.length <= MAX_AGENT_PREVIEW_FILES) return;
    const entries = await Promise.all(
      names.map(async (name) => {
        const full = path.join(dir, name);
        try {
          const stat = await fs.promises.stat(full);
          return stat.isFile() ? { full, mtimeMs: stat.mtimeMs } : null;
        } catch {
          return null;
        }
      }),
    );
    const files = entries
      .filter((item): item is { full: string; mtimeMs: number } => item !== null)
      .sort((a, b) => a.mtimeMs - b.mtimeMs);
    for (let i = 0; i < files.length - MAX_AGENT_PREVIEW_FILES; i += 1) {
      await fs.promises.unlink(files[i]!.full).catch((err) => {
        console.warn("Failed to evict old agent preview file.", err);
      });
    }
  } catch (error) {
    console.warn("Failed to prune agent preview cache directory.", error);
  }
}

async function savePreviewBytes(
  dir: string,
  bytes: Uint8Array,
  mime: "image/png" | "image/jpeg" | "image/webp",
): Promise<{ id: string; previewPath: string; fileUrl: string }> {
  await fs.promises.mkdir(dir, { recursive: true });
  const hash = crypto.createHash("sha256").update(bytes).digest("hex");
  const previewPath = path.join(dir, `${hash}${extForMime(mime)}`);
  const tempPath = `${previewPath}.${process.pid}.${Date.now()}.tmp`;
  await fs.promises.writeFile(tempPath, bytes);
  try {
    await fs.promises.rename(tempPath, previewPath);
  } catch (error) {
    await fs.promises.writeFile(previewPath, bytes);
    await fs.promises.unlink(tempPath).catch((err) => console.warn("Temp preview cleanup failed.", err));
    console.warn("Preview rename fell back to direct write.", error);
  }
  await prunePreviewDir(dir);
  return { id: hash.slice(0, 16), previewPath, fileUrl: pathToFileURL(previewPath).href };
}

function loadTokensSafe(rendererDir: string | undefined, theme: StudioTheme): TokenMap {
  try {
    return loadThemeTokens(rendererDir ?? defaultRendererDir(), theme);
  } catch (error) {
    console.warn("Falling back to empty studio tokens for multimodal preview.", error);
    return {};
  }
}

async function captureHtmlToPng(
  capture: CardCaptureFn | undefined,
  html: string,
  index: number,
  width: number,
  height: number,
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  if (!capture) return { bytes: createHeadlessFallbackPng(`${index}:${width}x${height}:${html}`), width, height };
  const bytes = decodePngDataUrl(await capture(html, { index, width, height }));
  const meta = parseImageMeta(bytes);
  return { bytes, width: meta?.width ?? width, height: meta?.height ?? height };
}

export function resolveImageProviderCandidates(
  vault: DesktopIpcDependencies["vault"],
): { candidates: ImageProviderCandidate[]; activeProviderName: string | null } {
  const { providers, activeId } = listLlmProviders(vault);
  const active = providers.find((item) => item.id === activeId || item.isActive) ?? null;
  const ordered = active ? [active, ...providers.filter((item) => item.id !== active.id)] : providers;
  const candidates: ImageProviderCandidate[] = [];
  for (const item of ordered) {
    const protocol = inferImageProtocol(item.presetId, item.baseUrl, item.apiFormat);
    const apiKey = protocol ? getProviderSecret(vault, item.id) : "";
    if (!protocol || apiKey.length === 0) continue;
    const model = IMAGE_MODEL_HINT.test(item.model)
      ? item.model
      : defaultImageModelForProtocol(protocol, item.presetId);
    candidates.push({
      id: item.id, presetId: item.presetId, name: item.name, protocol, baseUrl: item.baseUrl, apiKey, model,
      ...(Object.keys(item.customHeaders).length > 0 ? { customHeaders: item.customHeaders } : {}),
    });
  }
  const monidKey = (vault.getSecret(MONID_KEY_ID) ?? "").trim();
  if (monidKey.length > 0) {
    candidates.push({
      id: "monid", presetId: "monid", name: "Monid", protocol: "monid",
      baseUrl: "https://api.monid.ai", apiKey: monidKey, model: defaultImageModelForProtocol("monid"),
    });
  }
  return { candidates, activeProviderName: active?.name ?? null };
}

async function resolveLibraryBaseImage(
  deps: DesktopIpcDependencies,
  baseImageId: string,
): Promise<CoverSourceImage | undefined> {
  if (!deps.mediaLibrary || !deps.readMediaAsset) return undefined;
  const asset = (await deps.mediaLibrary.listAssets()).find((item) => item.id === baseImageId);
  const file = asset ? await deps.readMediaAsset(asset.fileUrl) : null;
  if (!asset || !file) return undefined;
  return { dataUrl: `data:${asset.mime};base64,${Buffer.from(file.bytes).toString("base64")}`, width: asset.width, height: asset.height };
}

export function createAgentMultimodalHost(
  deps: DesktopIpcDependencies,
  options: { fetchImpl?: typeof fetch } = {},
): MediaDeskMultimodalHost {
  const previewDir = resolvePreviewDir(deps.dataDir);
  return {
    async generateCardImages(input) {
      let markdown = input.markdown ?? "";
      let title = input.title;
      if (input.draftId && deps.runtime) {
        const draft = await deps.runtime.getDraft(input.draftId);
        markdown = draft.markdown;
        title = title ?? draft.title;
      }
      if (markdown.trim().length === 0) markdown = title ?? "内容卡片";
      const tokens = loadTokensSafe(deps.rendererDir, input.theme);
      const pages = buildCardPages({
        markdown, ...(title ? { title } : {}), ...(input.subtitle ? { subtitle: input.subtitle } : {}),
        theme: input.theme, scale: 1,
      }).slice(0, input.maxPages);
      const htmls = renderCardHtmlPages(pages, { theme: input.theme, tokens });
      const fileNames = buildCardFileNames(slugifyFileName(title, "cards"), pages.length);
      const attachments: AgentImageAttachment[] = [];
      for (let i = 0; i < pages.length; i += 1) {
        const page = pages[i]!;
        const captured = await captureHtmlToPng(deps.captureCardHtml, htmls[i]!, page.index, page.width, page.height);
        const saved = await savePreviewBytes(previewDir, captured.bytes, "image/png");
        attachments.push({
          ...saved, kind: "image", mime: "image/png", width: captured.width, height: captured.height,
          title: i === 0 && title ? title : `${title ?? "信息卡片"} · 第 ${i + 1} 页`,
          ...(i === 0 && input.subtitle ? { subtitle: input.subtitle } : {}),
          aspectLabel: "3:4 卡片", source: "local-card", suggestedFileName: fileNames[i]!,
          suggestedFolder: "Pi助手卡片", suggestedTags: ["Pi助手", "信息卡片"],
        });
      }
      return { summary: `已生成 ${attachments.length} 张 3:4 本地信息卡片。`, attachments };
    },

    async generateCoverImages(input) {
      let image: CoverSourceImage | undefined;
      let fallbackReason: string | undefined;
      if (input.useAiBackground) {
        const { candidates } = resolveImageProviderCandidates(deps.vault);
        const ai = await generateAiImageWithCascade(candidates, { prompt: input.backgroundPrompt || input.title, aspectRatio: "16:9" }, options);
        if (ai.ok) image = { dataUrl: `data:${ai.mime};base64,${Buffer.from(ai.bytes).toString("base64")}`, width: ai.width, height: ai.height };
        else fallbackReason = `封面底图未启用 AI 生图（${ai.reason}），已使用主题渐变底图渲染。`;
      } else if (input.baseImageId) {
        image = await resolveLibraryBaseImage(deps, input.baseImageId);
      }
      const built = buildWechatCover({
        title: input.title, ...(input.subtitle ? { subtitle: input.subtitle } : {}),
        theme: input.theme, align: input.align, focus: input.focus, scrimStrength: input.scrimStrength,
        ...(image ? { image } : {}),
      });
      if (!built.ok) throw new Error(built.message);
      const tokens = loadTokensSafe(deps.rendererDir, input.theme);
      const slug = slugifyFileName(input.title, "cover");
      const attachments: AgentImageAttachment[] = [];
      for (const [index, ratio] of coverRatioOrder().entries()) {
        const spec = built.cover.ratios[ratio];
        const html = renderWechatCoverHtml(built.cover, ratio, { theme: input.theme, tokens });
        const captured = await captureHtmlToPng(deps.captureCardHtml, html, index, spec.width, spec.height);
        const saved = await savePreviewBytes(previewDir, captured.bytes, "image/png");
        attachments.push({
          ...saved, kind: "image", mime: "image/png", width: captured.width, height: captured.height,
          title: `${input.title}（${spec.label}）`, ...(input.subtitle ? { subtitle: input.subtitle } : {}),
          aspectLabel: spec.label, source: "local-cover", ...(fallbackReason ? { fallbackReason } : {}),
          suggestedFileName: `${slug}-${ratio}.png`, suggestedFolder: "公众号封面", suggestedTags: ["Pi助手", "封面", ratio],
        });
      }
      return { summary: "已生成 2 张公众号封面（2.35:1 首图 + 1:1 方形）。", attachments, ...(fallbackReason ? { fallbackReason } : {}) };
    },

    async generateAiImage(input) {
      const { candidates, activeProviderName } = resolveImageProviderCandidates(deps.vault);
      let fallbackReason: string;
      if (candidates.length > 0) {
        const ai = await generateAiImageWithCascade(
          candidates,
          { prompt: input.prompt, aspectRatio: input.aspectRatio, style: input.style, modelOverride: input.model },
          options,
        );
        if (ai.ok) {
          const saved = await savePreviewBytes(previewDir, ai.bytes, ai.mime);
          const slug = slugifyFileName(input.fallbackTitle || input.prompt.slice(0, 24), "ai-image");
          return {
            summary: `已通过 ${ai.providerLabel} 生成 AI 配图。`,
            attachments: [{
              ...saved, kind: "image", title: input.fallbackTitle || input.prompt.slice(0, 32), mime: ai.mime,
              width: ai.width, height: ai.height, aspectLabel: input.aspectRatio, source: "ai-image",
              providerLabel: ai.providerLabel, prompt: input.prompt, suggestedFileName: `${slug}${extForMime(ai.mime)}`,
              suggestedFolder: "Pi助手AI绘画", suggestedTags: ["Pi助手", "AI绘画"],
            }],
          };
        }
        fallbackReason = `AI 生图请求失败（${ai.reason}），已自动降级为本地排版引擎渲染。`;
      } else {
        fallbackReason = activeProviderName
          ? `当前激活模型（${activeProviderName}）不支持生图，已改用本地排版引擎渲染；在「账号 → AI 与密钥」添加硅基流动 / OpenAI / Gemini / 302.AI 即可开启 AI 绘画。`
          : "未配置支持生图的 AI 模型，已改用本地排版引擎渲染；在「账号 → AI 与密钥」添加硅基流动 / OpenAI / Gemini / 302.AI 即可开启 AI 绘画。";
      }
      const title = input.fallbackTitle || input.prompt.slice(0, 28);
      const subtitle = input.fallbackSubtitle || "本地排版引擎生成";
      const tokens = loadTokensSafe(deps.rendererDir, input.fallbackTheme);
      const target = buildCardPages({ markdown: input.prompt, title, subtitle, theme: input.fallbackTheme, scale: 1 })[0]!;
      const html = renderCardHtmlPages([target], { theme: input.fallbackTheme, tokens })[0]!;
      const captured = await captureHtmlToPng(deps.captureCardHtml, html, 0, target.width, target.height);
      const saved = await savePreviewBytes(previewDir, captured.bytes, "image/png");
      return {
        summary: "已自动降级为本地排版引擎生成视觉卡片。",
        fallbackReason,
        attachments: [{
          ...saved, kind: "image", title, subtitle, mime: "image/png", width: captured.width, height: captured.height,
          aspectLabel: input.aspectRatio, source: "local-fallback", prompt: input.prompt, fallbackReason,
          suggestedFileName: `${slugifyFileName(title, "fallback-card")}.png`, suggestedFolder: "Pi助手卡片", suggestedTags: ["Pi助手", "本地排版"],
        }],
      };
    },

    async composeVideoStoryboard(input) {
      const { candidates } = resolveImageProviderCandidates(deps.vault);
      const tokens = loadTokensSafe(deps.rendererDir, input.theme);
      const slides: AgentStoryboardSlide[] = [];
      let usedAi = false;
      for (let i = 0; i < input.slides.length; i += 1) {
        const slide = input.slides[i]!;
        let saved: { id: string; previewPath: string; fileUrl: string } | null = null;
        let width = 1080;
        let height = 1440;
        if (slide.useAiVisual && candidates.length > 0) {
          const ai = await generateAiImageWithCascade(
            candidates, { prompt: slide.visualPrompt || `${slide.heading}\n${slide.body}`, aspectRatio: input.aspect }, options,
          );
          if (ai.ok) {
            saved = await savePreviewBytes(previewDir, ai.bytes, ai.mime);
            width = ai.width;
            height = ai.height;
            usedAi = true;
          }
        }
        if (!saved) {
          const pages = buildCardPages({ markdown: `## ${slide.heading}\n\n${slide.body}`, title: slide.heading, subtitle: slide.voiceover, theme: input.theme, scale: 1 });
          const target = pages[1] ?? pages[0]!;
          const html = renderCardHtmlPages([target], { theme: input.theme, tokens })[0]!;
          const captured = await captureHtmlToPng(deps.captureCardHtml, html, i, target.width, target.height);
          saved = await savePreviewBytes(previewDir, captured.bytes, "image/png");
          width = captured.width;
          height = captured.height;
        }
        slides.push({
          index: i, heading: slide.heading, ...(slide.voiceover ? { voiceover: slide.voiceover } : {}),
          previewPath: saved.previewPath, fileUrl: saved.fileUrl, width, height,
        });
      }
      const board: AgentStoryboardAttachment = {
        id: crypto.createHash("sha256").update(`${input.title}:${slides.length}`).digest("hex").slice(0, 16),
        kind: "storyboard", title: input.title, aspect: input.aspect, secondsPerSlide: input.secondsPerSlide,
        slides, source: usedAi ? "hybrid-ai" : "local-storyboard",
      };
      return { summary: `已生成 ${slides.length} 镜短视频分镜（${input.aspect}），可一键合成 .webm 视频。`, attachments: [board] };
    },
  };
}

async function hydratePreviewDataUrl(previewPath: string, mime: string, rootPrefix: string): Promise<{ allowed: boolean; dataUrl?: string }> {
  const resolved = path.resolve(previewPath);
  if (!resolved.startsWith(rootPrefix)) return { allowed: false };
  try {
    const stat = await fs.promises.stat(resolved);
    if (!stat.isFile()) return { allowed: false };
    if (stat.size > MAX_IPC_IMAGE_BYTES) return { allowed: true };
    const buf = await fs.promises.readFile(resolved);
    return { allowed: true, dataUrl: `data:${mime};base64,${buf.toString("base64")}` };
  } catch {
    return { allowed: false };
  }
}

export async function extractAgentAttachments(
  events: readonly PiAgentProgressEvent[],
  dataDir: string | undefined,
): Promise<AgentAttachment[]> {
  const root = resolvePreviewDir(dataDir);
  const rootPrefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  const out: AgentAttachment[] = [];
  for (const event of events) {
    if (event.type !== "tool_end" || event.isError) continue;
    const details = isRecord(event.result) && "details" in event.result ? event.result.details : event.result;
    if (!isRecord(details) || !Array.isArray(details.attachments)) continue;
    for (const raw of details.attachments) {
      if (out.length >= MAX_IPC_ATTACHMENTS) return out;
      if (!isRecord(raw) || typeof raw.kind !== "string") continue;
      if (raw.kind === "image" && typeof raw.previewPath === "string") {
        const mime = typeof raw.mime === "string" ? raw.mime : "image/png";
        const hydrated = await hydratePreviewDataUrl(raw.previewPath, mime, rootPrefix);
        if (!hydrated.allowed) continue;
        const { dataUrl: _old, ...base } = raw as unknown as AgentImageAttachment;
        out.push(hydrated.dataUrl ? { ...base, dataUrl: hydrated.dataUrl } : base);
      } else if (raw.kind === "storyboard" && Array.isArray(raw.slides)) {
        const slides: AgentStoryboardSlide[] = [];
        for (const rawSlide of raw.slides) {
          if (!isRecord(rawSlide) || typeof rawSlide.previewPath !== "string") continue;
          const hydrated = await hydratePreviewDataUrl(rawSlide.previewPath, "image/png", rootPrefix);
          if (!hydrated.allowed) continue;
          const { dataUrl: _old, ...slideBase } = rawSlide as unknown as AgentStoryboardSlide;
          slides.push(hydrated.dataUrl ? { ...slideBase, dataUrl: hydrated.dataUrl } : slideBase);
        }
        if (slides.length > 0) out.push({ ...(raw as unknown as AgentStoryboardAttachment), slides });
      }
    }
  }
  return out;
}
