import crypto from "node:crypto";
import type { SessionContext } from "./session-protocol.ts";
import {
  HumanActionRequiredError,
  SessionExpiredError,
  SessionNotReadyError,
} from "./session-protocol.ts";
import {
  MediaUploadAssetError,
  MediaUploadUnavailableError,
  type MediaPlatform,
  type MediaUploader,
} from "../../../../packages/core/src/studio/media-rewrite.ts";

export type { MediaPlatform, MediaUploader };
export { MediaUploadAssetError, MediaUploadUnavailableError };

export const MEDIA_UPLOAD_ENDPOINTS: Readonly<Record<MediaPlatform, string>> = {
  "wechat-mp": "https://mp.weixin.qq.com/cgi-bin/filetransfer?action=upload_material",
  xiaohongshu: "https://creator.xiaohongshu.com/api/media/upload",
};

const DEFAULT_TIMEOUT_MS = 20_000;

export interface MediaAsset {
  bytes: Uint8Array;
  fileName: string;
  contentType: string;
}

export interface MediaUploadTransportOptions {
  getSession: (platform: MediaPlatform) => Promise<SessionContext>;
  readAsset: (src: string) => Promise<MediaAsset | null>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function uploadUrl(platform: MediaPlatform, session: SessionContext): string {
  const endpoint = MEDIA_UPLOAD_ENDPOINTS[platform];
  if (platform === "wechat-mp" && session.urlToken) {
    const separator = endpoint.includes("?") ? "&" : "?";
    return `${endpoint}${separator}token=${encodeURIComponent(session.urlToken)}`;
  }
  return endpoint;
}

function encodeMultipart(
  boundary: string,
  asset: MediaAsset,
): { body: Uint8Array<ArrayBuffer>; contentType: string } {
  const encoder = new TextEncoder();
  const fileName = asset.fileName.replace(/["\\\r\n]/g, "_");
  const prefix = encoder.encode(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="${fileName}"\r\n` +
      `Content-Type: ${asset.contentType}\r\n\r\n`,
  );
  const suffix = encoder.encode(`\r\n--${boundary}--\r\n`);
  const body = new Uint8Array(prefix.length + asset.bytes.length + suffix.length);
  body.set(prefix, 0);
  body.set(asset.bytes, prefix.length);
  body.set(suffix, prefix.length + asset.bytes.length);
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}

export function buildMediaUploadRequest(
  platform: MediaPlatform,
  session: SessionContext,
  asset: MediaAsset,
): { url: string; init: RequestInit } {
  const boundary = `----mediadesk${crypto.randomUUID().replace(/-/g, "")}`;
  const { body, contentType } = encodeMultipart(boundary, asset);
  return {
    url: uploadUrl(platform, session),
    init: {
      method: "POST",
      headers: {
        Cookie: session.cookieHeader,
        "User-Agent": session.userAgent,
        "Content-Type": contentType,
        "Content-Length": String(body.length),
      },
      body,
    },
  };
}

function readUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return /^https:\/\//i.test(trimmed) ? trimmed : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function parseMediaUploadResponse(
  platform: MediaPlatform,
  payload: unknown,
): { url: string } {
  const record = asRecord(payload);
  const data = record ? asRecord(record.data) : null;
  const candidates =
    platform === "wechat-mp"
      ? [record?.url, record?.cdn_url, data?.url]
      : [data?.url, record?.url];
  for (const candidate of candidates) {
    const url = readUrl(candidate);
    if (url) return { url };
  }
  throw new Error("media upload response did not include an https url");
}

function mapSessionError(platform: MediaPlatform, error: unknown): MediaUploadUnavailableError {
  if (error instanceof SessionExpiredError) {
    return new MediaUploadUnavailableError(platform, "session_expired");
  }
  if (error instanceof HumanActionRequiredError) {
    return new MediaUploadUnavailableError(platform, "human_action_required");
  }
  if (error instanceof SessionNotReadyError) {
    return new MediaUploadUnavailableError(platform, "session_unavailable");
  }
  return new MediaUploadUnavailableError(platform, "session_unavailable");
}

export function createSessionMediaUploader(options: MediaUploadTransportOptions): MediaUploader {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return {
    async upload(input): Promise<{ url: string }> {
      const { platform, src } = input;
      let session: SessionContext;
      try {
        session = await options.getSession(platform);
      } catch (error) {
        throw mapSessionError(platform, error);
      }

      let asset: MediaAsset | null;
      try {
        asset = await options.readAsset(src);
      } catch {
        throw new MediaUploadAssetError(platform);
      }
      if (!asset) throw new MediaUploadAssetError(platform);

      const request = buildMediaUploadRequest(platform, session, asset);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response: Response;
      try {
        response = await fetchImpl(request.url, { ...request.init, signal: controller.signal });
      } catch {
        if (controller.signal.aborted) throw new Error("timeout");
        throw new Error("network_error");
      } finally {
        clearTimeout(timer);
      }

      if (response.status === 401 || response.status === 403) {
        throw new MediaUploadUnavailableError(platform, "session_expired");
      }
      if (!response.ok) throw new Error(`http ${response.status}`);

      const payload: unknown = await response.json();
      return parseMediaUploadResponse(platform, payload);
    },
  };
}
