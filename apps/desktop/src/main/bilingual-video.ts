import { createHash } from "node:crypto";
import type { BilingualDocument, BilingualVideoMeta } from "../shared/bilingual.ts";
import type { IpcResult } from "../shared/ipc-contract.ts";
import { decodeFirstFrame, encodeVideo, inspectVideo, videoAvailable } from "./video-encoder.ts";
import type { DesktopIpcDependencies } from "./ipc-types.ts";
import { fail, isRecord, ok } from "./ipc-result.ts";
import {
  bilingualDocDir,
  bilingualErrorMessage,
  loadBilingualDocument,
  readDocFile,
  writeDocFile,
} from "./bilingual-store.ts";

const VIDEO_FILE = "video.mp4";
const META_FILE = "video.json";
const PNG_SIGNATURE = "89504e470d0a1a0a";

function validateFrames(raw: unknown, cards: number): Buffer[] {
  if (!Array.isArray(raw) || raw.length !== 4 || raw.length !== cards) throw Error("视频画面需与四张卡片一致。");
  return raw.map(value => {
    if (!(value instanceof Uint8Array) || value.length < 50 || value.length > 12 * 1024 * 1024) {
      throw Error("视频画面大小无效。");
    }
    const bytes = Buffer.from(value);
    if (bytes.subarray(0, 8).toString("hex") !== PNG_SIGNATURE || bytes.readUInt32BE(16) !== 1080 || bytes.readUInt32BE(20) !== 1440) {
      throw Error("视频画面尺寸需为 1080×1440。");
    }
    return bytes;
  });
}

function parseMeta(raw: unknown): BilingualVideoMeta {
  if (!isRecord(raw)) throw Error("视频记录损坏。");
  const { revision, seconds, width, height, fps, frames, sha256, at } = raw;
  if (
    typeof revision !== "number" || !Number.isInteger(revision) || revision < 1 ||
    typeof seconds !== "number" || !Number.isFinite(seconds) ||
    typeof width !== "number" || typeof height !== "number" ||
    typeof fps !== "number" || typeof frames !== "number" || !Number.isInteger(frames) ||
    typeof sha256 !== "string" || typeof at !== "string"
  ) throw Error("视频记录损坏。");
  return { revision, seconds, width, height, fps, frames, sha256, at };
}

export interface RenderVideoOptions {
  available?: () => Promise<boolean>;
  encode?: (pages: Buffer[], seconds: number) => Promise<Buffer>;
}

export async function renderBilingualVideo(
  dataDir: string,
  id: string,
  revision: number,
  frames: unknown,
  seconds: number,
  options: RenderVideoOptions = {},
): Promise<{ video: Uint8Array; meta: BilingualVideoMeta }> {
  const doc: BilingualDocument | null = await loadBilingualDocument(dataDir, id);
  if (!doc) throw Error("未找到双语作品。");
  if (!Number.isInteger(revision) || revision !== doc.xhs.revision) throw Error("源稿已更新，请重新生成视频。");
  if (!Number.isFinite(seconds) || seconds < 2 || seconds > 10) throw Error("单张卡片时长需为 2 至 10 秒。");
  const pages = validateFrames(frames, doc.xhs.cards.length);
  const available = options.available ?? videoAvailable;
  if (!(await available())) throw Error("未检测到受支持的本机 FFmpeg 和 ffprobe，已保留原稿。");
  const encode = options.encode ?? encodeVideo;
  const mp4 = await encode(pages, seconds);
  await decodeFirstFrame(mp4);
  const probe = await inspectVideo(mp4);
  if (probe.width !== 1080 || probe.height !== 1440) throw Error("视频帧校验失败。");
  const dir = await bilingualDocDir(dataDir, id);
  const meta: BilingualVideoMeta = {
    revision,
    seconds,
    width: probe.width,
    height: probe.height,
    fps: probe.fps,
    frames: probe.frames,
    sha256: createHash("sha256").update(mp4).digest("hex"),
    at: new Date().toISOString(),
  };
  await writeDocFile(dir, VIDEO_FILE, mp4);
  await writeDocFile(dir, META_FILE, JSON.stringify(meta, null, 2));
  return { video: new Uint8Array(mp4), meta };
}

export function videoWorks(deps: DesktopIpcDependencies) {
  return async (payload: Record<string, unknown>): Promise<IpcResult<unknown>> => {
    if (!deps.dataDir || typeof payload.id !== "string") return fail("INVALID_PAYLOAD");
    try {
      if (payload.op === "bilingual-video-render") {
        if (typeof payload.revision !== "number") return fail("INVALID_PAYLOAD");
        const seconds = payload.seconds === undefined ? 3 : payload.seconds;
        if (typeof seconds !== "number") return fail("INVALID_PAYLOAD");
        const result = await renderBilingualVideo(deps.dataDir, payload.id, payload.revision, payload.frames, seconds);
        return ok(result);
      }
      if (payload.op === "bilingual-video-read") {
        const dir = await bilingualDocDir(deps.dataDir, payload.id);
        const mp4 = await readDocFile(dir, VIDEO_FILE, 128 * 1024 * 1024);
        const metaBytes = await readDocFile(dir, META_FILE, 65536);
        if (!mp4 || !metaBytes) return ok(null);
        let parsed: unknown;
        try {
          parsed = JSON.parse(metaBytes.toString("utf8"));
        } catch {
          throw Error("视频记录损坏。");
        }
        return ok({ video: new Uint8Array(mp4), meta: parseMeta(parsed) });
      }
      return fail("INVALID_PAYLOAD");
    } catch (error) {
      return fail("EDIT_FAILED", bilingualErrorMessage(error));
    }
  };
}
