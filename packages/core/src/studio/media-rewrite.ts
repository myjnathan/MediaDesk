export type MediaPlatform = "wechat-mp" | "xiaohongshu";

export type MediaWarningCode =
  | "MEDIA_SESSION_UNAVAILABLE"
  | "MEDIA_ASSET_MISSING"
  | "MEDIA_UPLOAD_FAILED";

export interface MediaWarning {
  code: MediaWarningCode;
  message: string;
  src: string;
}

export interface MediaUploader {
  upload(input: { platform: MediaPlatform; src: string; alt: string }): Promise<{ url: string }>;
}

export interface MediaRewriteResult {
  markdown: string;
  rewritten: number;
  warnings: MediaWarning[];
}

export class MediaUploadUnavailableError extends Error {
  readonly platform: MediaPlatform;
  readonly reason: "session_unavailable" | "session_expired" | "human_action_required";

  constructor(
    platform: MediaPlatform,
    reason: MediaUploadUnavailableError["reason"],
  ) {
    super(`MediaUploadUnavailableError: platform=${platform} reason=${reason}`);
    this.name = "MediaUploadUnavailableError";
    this.platform = platform;
    this.reason = reason;
  }
}

export class MediaUploadAssetError extends Error {
  readonly platform: MediaPlatform;

  constructor(platform: MediaPlatform) {
    super(`MediaUploadAssetError: platform=${platform}`);
    this.name = "MediaUploadAssetError";
    this.platform = platform;
  }
}

const IMAGE_PATTERN = /!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"([^"]*)")?\s*\)/g;

const WARNING_MESSAGES: Record<MediaWarningCode, string> = {
  MEDIA_SESSION_UNAVAILABLE: "平台会话不可用，已保留原图",
  MEDIA_ASSET_MISSING: "图片素材不可读取，已保留原图",
  MEDIA_UPLOAD_FAILED: "图片上传失败，已保留原图",
};

function warningFor(error: unknown, src: string): MediaWarning {
  let code: MediaWarningCode = "MEDIA_UPLOAD_FAILED";
  if (error instanceof MediaUploadUnavailableError) code = "MEDIA_SESSION_UNAVAILABLE";
  else if (error instanceof MediaUploadAssetError) code = "MEDIA_ASSET_MISSING";
  return { code, message: WARNING_MESSAGES[code], src };
}

function isHttpsUrl(value: unknown): value is string {
  return typeof value === "string" && /^https:\/\//i.test(value.trim());
}

export async function rewriteMarkdownMedia(options: {
  markdown: string;
  platform: MediaPlatform;
  uploader?: MediaUploader;
}): Promise<MediaRewriteResult> {
  const warnings: MediaWarning[] = [];
  let rewritten = 0;

  if (!options.uploader) {
    for (const match of options.markdown.matchAll(IMAGE_PATTERN)) {
      warnings.push({
        code: "MEDIA_SESSION_UNAVAILABLE",
        message: WARNING_MESSAGES.MEDIA_SESSION_UNAVAILABLE,
        src: match[2] ?? "",
      });
    }
    return { markdown: options.markdown, rewritten: 0, warnings };
  }

  let output = "";
  let cursor = 0;
  for (const match of options.markdown.matchAll(IMAGE_PATTERN)) {
    const [whole, alt = "", src = "", title] = match;
    const start = match.index ?? cursor;
    output += options.markdown.slice(cursor, start);
    cursor = start + whole.length;

    try {
      const uploaded = await options.uploader.upload({
        platform: options.platform,
        src,
        alt,
      });
      if (!isHttpsUrl(uploaded.url)) {
        throw new Error("upload did not return an https url");
      }
      const suffix = title !== undefined ? ` "${title}"` : "";
      output += `![${alt}](${uploaded.url.trim()}${suffix})`;
      rewritten += 1;
    } catch (error) {
      output += whole;
      warnings.push(warningFor(error, src));
    }
  }
  output += options.markdown.slice(cursor);

  return { markdown: output, rewritten, warnings };
}
