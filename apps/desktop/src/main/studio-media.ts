import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  StudioError,
  type DraftTargetPlatform,
} from "../../../../packages/core/src/studio/draft-first.ts";
import type { MediaAsset, MediaPlatform } from "../adapters/media-upload.ts";
import { DraftUnsupportedError } from "../adapters/draft-push.ts";
import {
  HumanActionRequiredError,
  SessionExpiredError,
  SessionNotReadyError,
} from "../adapters/session-protocol.ts";
import { MediaDeskRuntimeError } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import type { DraftBatchStatus, IpcErrorCode } from "../shared/ipc-contract.ts";

const MEDIA_CONTENT_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

export async function readLocalMediaAsset(src: string): Promise<MediaAsset | null> {
  if (/^https?:\/\//i.test(src) || src.startsWith("data:")) return null;
  let filePath = src;
  try {
    if (src.startsWith("file://")) filePath = fileURLToPath(src);
  } catch {
    return null;
  }
  try {
    const bytes = await fs.promises.readFile(filePath);
    return {
      bytes: new Uint8Array(bytes),
      fileName: path.basename(filePath),
      contentType: MEDIA_CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? "application/octet-stream",
    };
  } catch {
    return null;
  }
}

export function isMediaPlatform(platform: DraftTargetPlatform): platform is MediaPlatform {
  return platform === "wechat-mp" || platform === "xiaohongshu";
}

export function mapBatchPushError(error: unknown): {
  status: DraftBatchStatus;
  errorCode: IpcErrorCode;
} {
  if (error instanceof StudioError && error.code === "push_not_configured") {
    return { status: "push_not_configured", errorCode: "PUSH_NOT_CONFIGURED" };
  }
  if (error instanceof MediaDeskRuntimeError && error.code === "draft_not_found") {
    return { status: "failed", errorCode: "DRAFT_NOT_FOUND" };
  }
  if (error instanceof DraftUnsupportedError) {
    return { status: "draft_unsupported", errorCode: "DRAFT_UNSUPPORTED" };
  }
  if (error instanceof HumanActionRequiredError) {
    return { status: "human_action_required", errorCode: "HUMAN_ACTION_REQUIRED" };
  }
  if (error instanceof SessionExpiredError) {
    return { status: "session_expired", errorCode: "SESSION_EXPIRED" };
  }
  if (error instanceof SessionNotReadyError) {
    return { status: "session_not_ready", errorCode: "SESSION_NOT_READY" };
  }
  return { status: "failed", errorCode: "INTERNAL_ERROR" };
}

export const ATTENTION_STATUSES: ReadonlySet<DraftBatchStatus> = new Set([
  "session_expired",
  "human_action_required",
  "session_not_ready",
]);
