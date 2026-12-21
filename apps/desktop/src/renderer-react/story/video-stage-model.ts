export type VideoPreviewState = { masked: boolean; muted: boolean; time: number };

export const SAFE_ZONE = { top: 0.08, bottom: 0.17, right: 0.13 } as const;

export function initialPreviewState(): VideoPreviewState {
  return { masked: false, muted: false, time: 0 };
}

export function toggleMask(state: VideoPreviewState): VideoPreviewState {
  return { ...state, masked: !state.masked };
}

export function toggleMute(state: VideoPreviewState): VideoPreviewState {
  return { ...state, muted: !state.muted };
}

export function clampScrub(time: number, duration: number): number {
  if (!Number.isFinite(time) || !Number.isFinite(duration) || duration <= 0) return 0;
  return Math.min(duration, Math.max(0, Number(time.toFixed(2))));
}

export function videoFreshness(clipRevision: number | undefined, deckRevision: number): "empty" | "stale" | "fresh" {
  if (clipRevision === undefined) return "empty";
  return clipRevision === deckRevision ? "fresh" : "stale";
}
