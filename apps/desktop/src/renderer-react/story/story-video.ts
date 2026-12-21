import { renderCardsToVideoReel } from "../domain/video-reel.ts";
import { planProduction } from "../../shared/production-plan.ts";
import { work } from "./art.ts";

export interface ClipData {
  url: string;
  bytes: Uint8Array;
  seconds?: number;
  pageEnds?: number[];
  voice?: boolean;
}

export function wantsMp4(goal: string) {
  return planProduction(goal).format !== "images";
}

export async function loadClip(id: string, mp4: boolean, voice = false): Promise<ClipData> {
  const { video, seconds, pageDurations } = await work<{ video: Uint8Array; seconds?: number; pageDurations?: number[] }>(
    "read",
    { id, part: voice ? "voice" : mp4 ? "mp4" : "video" },
  );
  const pageEnds = pageDurations?.reduce((ends, value) => [...ends, (ends.at(-1) ?? 0) + value], [] as number[]);
  return {
    bytes: video,
    seconds,
    voice,
    pageEnds,
    url: URL.createObjectURL(new Blob([new Uint8Array(video)], { type: mp4 ? "video/mp4" : "video/webm" })),
  };
}

export async function makeVideoClip(frames: string[], setBusy: (label: string) => void) {
  const result = await renderCardsToVideoReel(frames, "3:4", (v) => setBusy("制作视频 " + Math.round(v * 100) + "%"), 3);
  try {
    const el = document.createElement("video");
    el.src = result.blobUrl;
    await new Promise<void>((ok, no) => {
      el.onloadeddata = () => ok();
      el.onerror = () => no(Error("视频无法重开。"));
    });
    if (!el.videoWidth) throw Error("视频没有画面。");
    return { url: result.blobUrl, bytes: new Uint8Array(await result.blob.arrayBuffer()) };
  } catch (error) {
    URL.revokeObjectURL(result.blobUrl);
    throw error;
  }
}
