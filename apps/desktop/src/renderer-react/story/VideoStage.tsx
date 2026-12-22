import { useEffect, useRef, useState } from "react";
import { Crop, EyeOff, Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import {
  SAFE_ZONE, clampScrub, initialPreviewState, toggleMask, toggleMute, videoFreshness,
  type VideoPreviewState,
} from "./video-stage-model.ts";

export interface VideoStageClip {
  url: string;
  seconds?: number;
  revision?: number;
  pageEnds?: number[];
}

interface VideoStageProps {
  clip: VideoStageClip | null;
  deckRevision: number;
  busy?: string;
  onRender(): void;
}

function durationOf(clip: VideoStageClip | null): number {
  return clip?.seconds && clip.seconds > 0 ? clip.seconds * 4 : 12;
}

export function VideoStage({ clip, deckRevision, busy, onRender }: VideoStageProps) {
  const player = useRef<HTMLVideoElement>(null);
  const [preview, setPreview] = useState<VideoPreviewState>(initialPreviewState);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(() => durationOf(clip));
  const freshness = videoFreshness(clip?.revision, deckRevision);

  useEffect(() => {
    setPreview(initialPreviewState());
    setPlaying(false);
    setDuration(durationOf(clip));
  }, [clip?.url, clip?.seconds]);

  useEffect(() => {
    if (player.current) player.current.muted = preview.muted;
  }, [preview.muted, clip?.url]);

  const scrub = (value: number) => {
    const time = clampScrub(value, duration);
    setPreview(state => ({ ...state, time }));
    if (player.current) player.current.currentTime = time;
  };

  const togglePlay = () => {
    const element = player.current;
    if (!element) return;
    if (element.paused) {
      void element.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    } else {
      element.pause();
      setPlaying(false);
    }
  };

  return (
    <section className="video-stage" aria-label="代码短片预览">
      <div className="video-stage-frame">
        {clip ? (
          <video
            ref={player}
            src={clip.url}
            playsInline
            muted={preview.muted}
            onLoadedMetadata={(event) => {
              const value = event.currentTarget.duration;
              if (Number.isFinite(value) && value > 0) setDuration(value);
            }}
            onTimeUpdate={(event) => {
              const time = event.currentTarget.currentTime;
              setPreview(state => ({ ...state, time: clampScrub(time, duration) }));
            }}
            onEnded={() => setPlaying(false)}
          />
        ) : (
          <div className="video-stage-empty"><small>尚未生成本地 3:4 视频</small></div>
        )}
        {preview.masked && (
          <div className="video-safe-zone" data-safe-zone="simulated" role="note" aria-label="模拟平台遮挡区">
            <span className="video-safe-bottom" style={{ height: SAFE_ZONE.bottom * 100 + "%" }} />
            <span className="video-safe-right" style={{ width: SAFE_ZONE.right * 100 + "%" }} />
            <span className="video-safe-label">模拟平台遮罩 · 底部/右侧为 UI 遮挡区，非真机实测</span>
          </div>
        )}
      </div>
      <div className="video-stage-controls">
        <button type="button" aria-label={playing ? "暂停" : "播放"} disabled={!clip} onClick={togglePlay}>
          {playing ? <Pause aria-hidden="true" size={14} /> : <Play aria-hidden="true" size={14} />}
        </button>
        <input
          type="range"
          aria-label="播放位置"
          min={0}
          max={Math.max(1, duration)}
          step={0.05}
          value={Math.min(preview.time, duration)}
          disabled={!clip}
          onChange={(event) => scrub(Number(event.target.value))}
        />
        <small className="video-stage-time">{preview.time.toFixed(1)}s / {Math.round(duration)}s</small>
        <button type="button" aria-pressed={preview.masked} onClick={() => setPreview(toggleMask)}>
          {preview.masked ? <EyeOff aria-hidden="true" size={14} /> : <Crop aria-hidden="true" size={14} />}
          {preview.masked ? "隐藏遮罩" : "平台遮罩"}
        </button>
        <button type="button" aria-pressed={preview.muted} onClick={() => setPreview(toggleMute)}>
          {preview.muted ? <VolumeX aria-hidden="true" size={14} /> : <Volume2 aria-hidden="true" size={14} />}
          {preview.muted ? "取消静音" : "静音预览"}
        </button>
        <button type="button" className="bl-primary" disabled={Boolean(busy)} onClick={onRender}>
          <RotateCcw aria-hidden="true" size={14} />
          {clip ? "重新生成" : "生成 3:4 视频"}
        </button>
      </div>
      <small className="video-stage-note">
        {freshness === "stale"
          ? "源稿已更新：当前视频对应 v" + clip?.revision + "，请重新生成后再核对。"
          : clip
            ? "本地 MP4 · 1080×1440 · 3:4 · 静音与遮罩均为本地预览"
            : "视频仅在本机编码与校验，不上传。"}
      </small>
    </section>
  );
}
