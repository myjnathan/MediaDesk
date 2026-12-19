// Multi-provider BYOK AI image generation client. Zero Electron imports; uses
// injectable fetchImpl and non-throwing cascade so callers can seamlessly fall
// back to local typographic card/cover rendering when no image model is ready.

import { VIRAL_COVER_SIZES } from "../viral-topics/cover.ts";
import { generateViralCover } from "../viral-topics/cover-client.ts";
import { parseImageMeta } from "./image-meta.ts";

export type ImageAspectRatio = "1:1" | "3:4" | "4:3" | "9:16" | "16:9";
export type ImageProviderProtocol = "openai" | "siliconflow" | "gemini" | "openai-compatible" | "monid";

export interface ImageProviderCandidate {
  id: string;
  presetId: string;
  name: string;
  protocol: ImageProviderProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  customHeaders?: Record<string, string>;
}

export interface AiImageRequest {
  prompt: string;
  aspectRatio?: ImageAspectRatio;
  style?: string;
  modelOverride?: string;
  timeoutMs?: number;
}

export interface AiImageSuccess {
  ok: true;
  bytes: Uint8Array;
  mime: "image/png" | "image/jpeg" | "image/webp";
  width: number;
  height: number;
  providerId: string;
  providerLabel: string;
  model: string;
}

export interface AiImageFailure {
  ok: false;
  reason: string;
  attempts: Array<{ providerLabel: string; error: string }>;
}

export type AiImageResult = AiImageSuccess | AiImageFailure;

export interface AiImageClientOptions {
  fetchImpl?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 45_000;
const RELAY_PRESETS = new Set(["302ai", "aihubmix", "newapi", "openrouter", "custom"]);
const BLOCKED_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1"]);
const SILICONFLOW_SIZES: Record<ImageAspectRatio, string> = {
  "1:1": "1024x1024",
  "3:4": "768x1024",
  "4:3": "1024x768",
  "9:16": "576x1024",
  "16:9": "1024x576",
};

export function inferImageProtocol(
  presetId: string,
  baseUrl: string,
  apiFormat?: string,
): ImageProviderProtocol | null {
  const preset = presetId.trim().toLowerCase();
  const url = baseUrl.trim().toLowerCase();
  const format = (apiFormat ?? "").trim().toLowerCase();
  if (preset === "deepseek" || url.includes("api.deepseek.com")) return null;
  if (preset === "anthropic" || preset === "packycode" || format === "anthropic-messages") return null;
  if (preset === "siliconflow" || url.includes("siliconflow")) return "siliconflow";
  if (preset === "google" || format === "google-generative-ai" || url.includes("generativelanguage.googleapis.com")) {
    return "gemini";
  }
  if (preset === "openai" || url.includes("api.openai.com")) return "openai";
  if (preset === "monid") return "monid";
  if (RELAY_PRESETS.has(preset) && url.length > 0) return "openai-compatible";
  return null;
}

export function defaultImageModelForProtocol(protocol: ImageProviderProtocol, presetId?: string): string {
  if (protocol === "siliconflow" || presetId === "siliconflow") return "black-forest-labs/FLUX.1-schnell";
  if (protocol === "gemini") return "gemini-2.5-flash-image";
  if (protocol === "monid") return "gpt-image-2.6-sunburst";
  return "gpt-image-1";
}

export function mapAspectToSize(aspect: ImageAspectRatio, protocol: ImageProviderProtocol): string {
  if (protocol === "gemini") return aspect;
  if (protocol === "siliconflow") return SILICONFLOW_SIZES[aspect];
  if (aspect === "1:1") return "1024x1024";
  return aspect === "3:4" || aspect === "9:16" ? "1024x1536" : "1536x1024";
}

function isAllowedRemoteImageUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(host) || host.endsWith(".local")) return false;
  if (/^(?:10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)) return false;
  return host.length > 0;
}

function findImagePayload(value: unknown, depth = 0): { b64: string; url: string } | null {
  if (depth > 4) return null;
  if (typeof value === "string") {
    const text = value.trim();
    if (text.startsWith("data:image/")) return { b64: text, url: "" };
    if (/^https:\/\//i.test(text)) return { b64: "", url: text };
    if (text.length > 100 && /^[A-Za-z0-9+/=\s]+$/.test(text)) return { b64: text, url: "" };
    return null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = findImagePayload(item, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const rec = value as Record<string, unknown>;
  const pick = (keys: readonly string[]) =>
    keys.map((k) => rec[k]).find((v): v is string => typeof v === "string" && v.trim().length > 0)?.trim() ?? "";
  const b64 = pick(["b64_json", "b64", "base64", "image_base64", "imageBase64"]);
  const url = pick(["url", "image_url", "imageUrl"]);
  if (b64.length > 0) return { b64, url };
  if (url.length > 0) return { b64: "", url };
  for (const key of ["data", "images", "image", "output", "result"]) {
    const hit = findImagePayload(rec[key], depth + 1);
    if (hit) return hit;
  }
  return null;
}

function decodeBase64Image(raw: string): Uint8Array {
  const match = /^data:image\/[a-z0-9.+-]+;base64,(.*)$/i.exec(raw.trim());
  return new Uint8Array(Buffer.from((match ? match[1]! : raw).replace(/\s+/g, ""), "base64"));
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function imagesEndpoint(baseUrl: string, protocol: ImageProviderProtocol): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (trimmed.endsWith("/images/generations")) return trimmed;
  if (protocol === "openai" && !/\/v1(?:\/|$)/i.test(trimmed)) return `${trimmed}/v1/images/generations`;
  return `${trimmed}/images/generations`;
}

async function requestCandidateBytes(
  candidate: ImageProviderCandidate,
  prompt: string,
  aspect: ImageAspectRatio,
  model: string,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<Uint8Array> {
  if (candidate.protocol === "monid") {
    const cover = await generateViralCover(
      { apiKey: candidate.apiKey, prompt, size: VIRAL_COVER_SIZES[aspect] },
      { fetchImpl },
    );
    return cover.bytes;
  }
  const baseHeaders: Record<string, string> = { "Content-Type": "application/json", ...candidate.customHeaders };
  if (candidate.protocol === "gemini") {
    const root = candidate.baseUrl.trim().replace(/\/+$/, "").replace(/\/v1beta$/i, "");
    const url = `${root}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetchWithTimeout(fetchImpl, url, {
      method: "POST",
      headers: { ...baseHeaders, "x-goog-api-key": candidate.apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: aspect } },
      }),
    }, timeoutMs);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { data?: string } }> } }> };
    const data = json.candidates?.[0]?.content?.parts?.find((p) => typeof p.inlineData?.data === "string")?.inlineData?.data;
    if (!data) throw new Error("Gemini 响应未包含 inlineData 图片");
    return decodeBase64Image(data);
  }
  const size = mapAspectToSize(aspect, candidate.protocol);
  const body = candidate.protocol === "siliconflow"
    ? { model, prompt, image_size: size, batch_size: 1 }
    : { model, prompt, n: 1, size };
  const res = await fetchWithTimeout(fetchImpl, imagesEndpoint(candidate.baseUrl, candidate.protocol), {
    method: "POST",
    headers: { ...baseHeaders, Authorization: `Bearer ${candidate.apiKey}` },
    body: JSON.stringify(body),
  }, timeoutMs);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const payload = findImagePayload(await res.json());
  if (!payload) throw new Error("上游未返回可用图片数据");
  if (payload.b64.length > 0) return decodeBase64Image(payload.b64);
  if (!isAllowedRemoteImageUrl(payload.url)) throw new Error("远端图片地址不在安全 HTTPS 允许范围内");
  const imgRes = await fetchWithTimeout(fetchImpl, payload.url, { method: "GET" }, timeoutMs);
  if (!imgRes.ok) throw new Error(`下载远端图片失败（HTTP ${imgRes.status}）`);
  return new Uint8Array(await imgRes.arrayBuffer());
}

export async function generateAiImageWithCascade(
  candidates: readonly ImageProviderCandidate[],
  request: AiImageRequest,
  options: AiImageClientOptions = {},
): Promise<AiImageResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const aspect: ImageAspectRatio = request.aspectRatio ?? "3:4";
  const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fullPrompt = request.style?.trim() ? `${request.prompt.trim()}\n风格要求：${request.style.trim()}` : request.prompt.trim();
  if (candidates.length === 0) {
    return {
      ok: false,
      reason: "未配置支持生图的模型（如当前仅激活 DeepSeek 等纯文本模型）。可使用本地卡片/封面渲染，或在「账号 → AI 与密钥」添加硅基流动 / OpenAI / Gemini / 302.AI。",
      attempts: [],
    };
  }
  const attempts: Array<{ providerLabel: string; error: string }> = [];
  for (const candidate of candidates) {
    const model = request.modelOverride?.trim() || candidate.model;
    try {
      const bytes = await requestCandidateBytes(candidate, fullPrompt, aspect, model, timeoutMs, fetchImpl);
      const meta = parseImageMeta(bytes);
      if (!meta || (meta.mime !== "image/png" && meta.mime !== "image/jpeg" && meta.mime !== "image/webp")) {
        throw new Error("返回数据不是有效的 PNG/JPEG/WebP 图片");
      }
      return { ok: true, bytes, mime: meta.mime, width: meta.width, height: meta.height, providerId: candidate.id, providerLabel: candidate.name, model };
    } catch (error) {
      attempts.push({ providerLabel: candidate.name, error: error instanceof Error ? error.message : String(error) });
    }
  }
  const last = attempts[attempts.length - 1];
  return { ok: false, reason: last ? `${last.providerLabel} 生图失败：${last.error}` : "所有生图通道均不可用", attempts };
}
