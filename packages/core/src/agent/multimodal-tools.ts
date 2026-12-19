// Multimodal Pi Agent tools for local card/cover/storyboard rendering and BYOK
// AI image generation. Separated from createMediaDeskTools() (frozen at 12
// read-only tools) with zero Electron imports & zero base64 bloat in sessions.

import { Type } from "@mariozechner/pi-ai";
import type { Static, TSchema } from "@mariozechner/pi-ai";
import type { AgentTool } from "@mariozechner/pi-agent-core";
import type { ImageAspectRatio } from "../media/ai-image-client.ts";
import { STUDIO_THEMES, type StudioTheme } from "../studio/tokens.ts";

export type AgentImageSource = "local-card" | "local-cover" | "ai-image" | "local-fallback";
export type AgentVideoAspectId = "9:16" | "3:4" | "16:9";

export interface AgentImageAttachment {
  id: string;
  kind: "image";
  title: string;
  subtitle?: string;
  previewPath: string;
  fileUrl: string;
  /** Hydrated ONLY on transient IPC response; NEVER persisted in session JSON or LLM content. */
  dataUrl?: string;
  mime: "image/png" | "image/jpeg" | "image/webp";
  width: number;
  height: number;
  aspectLabel?: string;
  source: AgentImageSource;
  providerLabel?: string;
  prompt?: string;
  fallbackReason?: string;
  suggestedFileName: string;
  suggestedFolder?: string;
  suggestedTags?: string[];
}

export interface AgentStoryboardSlide {
  index: number;
  heading: string;
  voiceover?: string;
  previewPath: string;
  fileUrl: string;
  /** Hydrated ONLY on transient IPC response; NEVER persisted in session JSON or LLM content. */
  dataUrl?: string;
  width: number;
  height: number;
}

export interface AgentStoryboardAttachment {
  id: string;
  kind: "storyboard";
  title: string;
  aspect: AgentVideoAspectId;
  secondsPerSlide: number;
  slides: AgentStoryboardSlide[];
  source: "local-storyboard" | "hybrid-ai";
  fallbackReason?: string;
}

export type AgentAttachment = AgentImageAttachment | AgentStoryboardAttachment;

export const AGENT_MULTIMODAL_TOOL_NAMES = [
  "generate_card_images",
  "generate_cover_images",
  "generate_ai_image",
  "compose_video_storyboard",
] as const;

export type AgentMultimodalToolName = (typeof AGENT_MULTIMODAL_TOOL_NAMES)[number];

export interface AgentMultimodalToolDetails {
  summary: string;
  attachments: AgentAttachment[];
  fallbackReason?: string;
}

export interface MediaDeskMultimodalHost {
  generateCardImages(input: {
    draftId?: string;
    markdown?: string;
    title?: string;
    subtitle?: string;
    theme: StudioTheme;
    maxPages: number;
  }): Promise<AgentMultimodalToolDetails>;

  generateCoverImages(input: {
    title: string;
    subtitle?: string;
    theme: StudioTheme;
    align: "left" | "center" | "right";
    focus: { x: number; y: number };
    scrimStrength: number;
    baseImageId?: string;
    useAiBackground: boolean;
    backgroundPrompt?: string;
  }): Promise<AgentMultimodalToolDetails>;

  generateAiImage(input: {
    prompt: string;
    aspectRatio: ImageAspectRatio;
    style?: string;
    model?: string;
    fallbackTitle?: string;
    fallbackSubtitle?: string;
    fallbackTheme: StudioTheme;
  }): Promise<AgentMultimodalToolDetails>;

  composeVideoStoryboard(input: {
    title: string;
    aspect: AgentVideoAspectId;
    theme: StudioTheme;
    secondsPerSlide: number;
    slides: Array<{
      heading: string;
      body: string;
      voiceover?: string;
      visualPrompt?: string;
      useAiVisual?: boolean;
    }>;
  }): Promise<AgentMultimodalToolDetails>;
}

const VALID_ASPECTS = new Set<ImageAspectRatio>(["1:1", "3:4", "4:3", "9:16", "16:9"]);
const VALID_VIDEO_ASPECTS = new Set<AgentVideoAspectId>(["9:16", "3:4", "16:9"]);
const VALID_ALIGNS = new Set<"left" | "center" | "right">(["left", "center", "right"]);

const clampNumber = (v: unknown, fallback: number, min: number, max: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

const normalizeTheme = (v: unknown): StudioTheme =>
  typeof v === "string" && (STUDIO_THEMES as readonly string[]).includes(v) ? (v as StudioTheme) : "apple";

const normalizeAspect = (v: unknown): ImageAspectRatio =>
  typeof v === "string" && VALID_ASPECTS.has(v as ImageAspectRatio) ? (v as ImageAspectRatio) : "3:4";

const normalizeVideoAspect = (v: unknown): AgentVideoAspectId =>
  typeof v === "string" && VALID_VIDEO_ASPECTS.has(v as AgentVideoAspectId) ? (v as AgentVideoAspectId) : "9:16";

const normalizeAlign = (v: unknown): "left" | "center" | "right" =>
  typeof v === "string" && VALID_ALIGNS.has(v as "left" | "center" | "right") ? (v as "left" | "center" | "right") : "left";

function stripDataUrls(attachment: AgentAttachment): AgentAttachment {
  if (attachment.kind === "image") {
    const { dataUrl: _omitted, ...rest } = attachment;
    return rest;
  }
  return { ...attachment, slides: attachment.slides.map(({ dataUrl: _omitted, ...slide }) => slide) };
}

function defineMediaTool<P extends TSchema>(
  name: AgentMultimodalToolName,
  label: string,
  description: string,
  parameters: P,
  run: (args: Static<P>) => Promise<AgentMultimodalToolDetails>,
): AgentTool<P, AgentMultimodalToolDetails> {
  return {
    name,
    label,
    description,
    parameters,
    execute: async (_toolCallId, args) => {
      const raw = await run(args);
      const attachments = raw.attachments.map(stripDataUrls);
      const details: AgentMultimodalToolDetails = {
        summary: raw.summary,
        attachments,
        ...(raw.fallbackReason ? { fallbackReason: raw.fallbackReason } : {}),
      };
      const text = JSON.stringify({
        ok: true,
        summary: details.summary,
        count: attachments.length,
        items: attachments.map((att) =>
          att.kind === "image"
            ? { kind: "image", title: att.title, width: att.width, height: att.height, source: att.source }
            : { kind: "storyboard", title: att.title, aspect: att.aspect, slideCount: att.slides.length, source: att.source },
        ),
        ...(details.fallbackReason ? { fallbackReason: details.fallbackReason } : {}),
      });
      return { content: [{ type: "text", text }], details };
    },
  };
}

const ThemeSchema = Type.Optional(Type.Union([Type.Literal("apple"), Type.Literal("paper"), Type.Literal("ink")]));
const AspectSchema = Type.Optional(
  Type.Union([Type.Literal("1:1"), Type.Literal("3:4"), Type.Literal("4:3"), Type.Literal("9:16"), Type.Literal("16:9")]),
);
const VideoAspectSchema = Type.Optional(Type.Union([Type.Literal("9:16"), Type.Literal("3:4"), Type.Literal("16:9")]));

export function createMediaDeskMultimodalTools(
  host: MediaDeskMultimodalHost,
): AgentTool<any, AgentMultimodalToolDetails>[] {
  const generateCardImages = defineMediaTool(
    "generate_card_images",
    "生成信息图卡",
    "将草稿或自定义 Markdown 渲染为本地 1080×1440 (3:4) PNG 信息卡片，适合小红书与公众号小绿书配图。",
    Type.Object({
      draftId: Type.Optional(Type.String({ minLength: 1 })),
      markdown: Type.Optional(Type.String({ minLength: 1, maxLength: 60_000 })),
      title: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
      subtitle: Type.Optional(Type.String({ maxLength: 200 })),
      theme: ThemeSchema,
      maxPages: Type.Optional(Type.Number({ minimum: 1, maximum: 12 })),
    }),
    async (args) =>
      host.generateCardImages({
        ...(args.draftId ? { draftId: args.draftId.trim() } : {}),
        ...(args.markdown ? { markdown: args.markdown } : {}),
        ...(args.title ? { title: args.title.trim() } : {}),
        ...(args.subtitle ? { subtitle: args.subtitle.trim() } : {}),
        theme: normalizeTheme(args.theme),
        maxPages: Math.floor(clampNumber(args.maxPages, 6, 1, 12)),
      }),
  );

  const generateCoverImages = defineMediaTool(
    "generate_cover_images",
    "生成双尺寸封面",
    "根据标题与副标题生成公众号首图 (2.35:1) 与方形封面 (1:1) 两张真实本地 PNG 封面。",
    Type.Object({
      title: Type.String({ minLength: 1, maxLength: 120 }),
      subtitle: Type.Optional(Type.String({ maxLength: 200 })),
      theme: ThemeSchema,
      align: Type.Optional(Type.Union([Type.Literal("left"), Type.Literal("center"), Type.Literal("right")])),
      focus: Type.Optional(Type.Object({ x: Type.Number({ minimum: 0, maximum: 1 }), y: Type.Number({ minimum: 0, maximum: 1 }) })),
      scrimStrength: Type.Optional(Type.Number({ minimum: 0, maximum: 0.85 })),
      baseImageId: Type.Optional(Type.String({ minLength: 1 })),
      useAiBackground: Type.Optional(Type.Boolean()),
      backgroundPrompt: Type.Optional(Type.String({ maxLength: 1000 })),
    }),
    async (args) =>
      host.generateCoverImages({
        title: args.title.trim(),
        ...(args.subtitle ? { subtitle: args.subtitle.trim() } : {}),
        theme: normalizeTheme(args.theme),
        align: normalizeAlign(args.align),
        focus: { x: clampNumber(args.focus?.x, 0.5, 0, 1), y: clampNumber(args.focus?.y, 0.5, 0, 1) },
        scrimStrength: clampNumber(args.scrimStrength, 0.45, 0, 0.85),
        ...(args.baseImageId ? { baseImageId: args.baseImageId.trim() } : {}),
        useAiBackground: args.useAiBackground === true,
        ...(args.backgroundPrompt ? { backgroundPrompt: args.backgroundPrompt.trim() } : {}),
      }),
  );

  const generateAiImage = defineMediaTool(
    "generate_ai_image",
    "AI 绘画配图",
    "调用已配置的 BYOK 生图模型（硅基流动/OpenAI/Gemini/302.AI）生成配图；若不支持生图则自动降级为本地高质量排版图卡。",
    Type.Object({
      prompt: Type.String({ minLength: 1, maxLength: 2000 }),
      aspectRatio: AspectSchema,
      style: Type.Optional(Type.String({ maxLength: 300 })),
      model: Type.Optional(Type.String({ maxLength: 120 })),
      fallbackTitle: Type.Optional(Type.String({ maxLength: 120 })),
      fallbackSubtitle: Type.Optional(Type.String({ maxLength: 200 })),
      fallbackTheme: ThemeSchema,
    }),
    async (args) =>
      host.generateAiImage({
        prompt: args.prompt.trim(),
        aspectRatio: normalizeAspect(args.aspectRatio),
        ...(args.style ? { style: args.style.trim() } : {}),
        ...(args.model ? { model: args.model.trim() } : {}),
        ...(args.fallbackTitle ? { fallbackTitle: args.fallbackTitle.trim() } : {}),
        ...(args.fallbackSubtitle ? { fallbackSubtitle: args.fallbackSubtitle.trim() } : {}),
        fallbackTheme: normalizeTheme(args.fallbackTheme),
      }),
  );

  const composeVideoStoryboard = defineMediaTool(
    "compose_video_storyboard",
    "生成短视频分镜",
    "将 2–12 个镜头渲染为有序分镜图卡（支持 9:16/3:4/16:9），供聊天气泡内一键合成 .webm 短视频。",
    Type.Object({
      title: Type.String({ minLength: 1, maxLength: 120 }),
      aspect: VideoAspectSchema,
      theme: ThemeSchema,
      secondsPerSlide: Type.Optional(Type.Number({ minimum: 1, maximum: 6 })),
      slides: Type.Array(
        Type.Object({
          heading: Type.String({ minLength: 1, maxLength: 100 }),
          body: Type.String({ minLength: 1, maxLength: 600 }),
          voiceover: Type.Optional(Type.String({ maxLength: 400 })),
          visualPrompt: Type.Optional(Type.String({ maxLength: 1000 })),
          useAiVisual: Type.Optional(Type.Boolean()),
        }),
        { minItems: 2, maxItems: 12 },
      ),
    }),
    async (args) =>
      host.composeVideoStoryboard({
        title: args.title.trim(),
        aspect: normalizeVideoAspect(args.aspect),
        theme: normalizeTheme(args.theme),
        secondsPerSlide: clampNumber(args.secondsPerSlide, 2.0, 1, 6),
        slides: args.slides.slice(0, 12).map((s) => ({
          heading: s.heading.trim(),
          body: s.body.trim(),
          ...(s.voiceover ? { voiceover: s.voiceover.trim() } : {}),
          ...(s.visualPrompt ? { visualPrompt: s.visualPrompt.trim() } : {}),
          ...(s.useAiVisual !== undefined ? { useAiVisual: s.useAiVisual } : {}),
        })),
      }),
  );

  return [generateCardImages, generateCoverImages, generateAiImage, composeVideoStoryboard];
}
