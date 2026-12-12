import { isAllowedMonidOverflowUrl } from "./cover.ts";
import { MonidError, runMonidEndpoint, type MonidOptions } from "./monid-http.ts";
import type { ViralCoverSize } from "./types.ts";

const VIRAL_COVER_ENDPOINT = "/openai/v1/image/gpt-image-2.6-sunburst";

export interface ViralCoverInput {
  apiKey: string;
  prompt: string;
  size: ViralCoverSize;
}

export interface ViralCoverResult {
  bytes: Uint8Array;
  mime: string;
  provider: string;
  url?: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function pickText(record: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim().length > 0) return value.trim();
  }
  return "";
}

function findCoverImage(
  value: unknown,
  depth = 0,
): { b64: string; url: string } | null {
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
      const found = findCoverImage(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  const record = asRecord(value);
  if (!record) return null;
  const b64 = pickText(record, ["b64_json", "b64", "base64", "image_base64", "imageBase64"]);
  const url = pickText(record, ["url", "image_url", "imageUrl", "overflow_url", "overflowUrl"]);
  if (b64.length > 0) return { b64, url };
  if (url.length > 0) return { b64: "", url };
  for (const key of ["data", "images", "image", "output", "result"]) {
    const found = findCoverImage(record[key], depth + 1);
    if (found) return found;
  }
  return null;
}

async function loadImageBytes(
  image: { b64: string; url: string },
  apiKey: string,
  options: MonidOptions,
): Promise<{ bytes: Uint8Array; mime: string; url?: string }> {
  if (image.b64.length > 0) {
    const match = /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/i.exec(image.b64);
    const mime = match ? match[1]!.toLowerCase() : "image/png";
    const payload = match ? match[2]! : image.b64;
    const bytes = Uint8Array.from(Buffer.from(payload.replace(/\s+/g, ""), "base64"));
    if (bytes.length === 0) throw new MonidError("invalid_response", "封面图片数据为空。");
    return { bytes, mime };
  }
  if (!isAllowedMonidOverflowUrl(image.url)) {
    throw new MonidError("blocked_url", "封面图片地址不在允许列表内。");
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(image.url, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
    });
  } catch (error) {
    throw new MonidError(
      "network",
      error instanceof Error ? error.message : "封面图片下载失败。",
    );
  }
  if (!response.ok) {
    throw new MonidError(
      "request_failed",
      `封面下载失败（HTTP ${response.status}）。`,
      response.status,
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length === 0) throw new MonidError("invalid_response", "封面图片数据为空。");
  const mime = response.headers.get("content-type")?.split(";")[0]?.trim() || "image/png";
  return { bytes, mime, url: image.url };
}

export async function generateViralCover(
  input: ViralCoverInput,
  options: MonidOptions = {},
): Promise<ViralCoverResult> {
  const apiKey = input.apiKey.trim();
  if (apiKey.length === 0) throw new MonidError("missing_key", "Monid API Key 未配置。");
  const output = await runMonidEndpoint(
    apiKey,
    VIRAL_COVER_ENDPOINT,
    {
      body: {
        prompt: input.prompt,
        size: `${input.size.width}x${input.size.height}`,
        n: 1,
      },
    },
    options,
  );
  const image = findCoverImage(output);
  if (!image) throw new MonidError("invalid_response", "Monid 未返回封面图片。");
  const loaded = await loadImageBytes(image, apiKey, options);
  return { ...loaded, provider: "monid-openai" };
}
