import { useEffect, useRef, useState } from "react";
import { planReel } from "../../domain/reel-plan.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { useStudioStore } from "../../stores/studio-store.ts";
import {
  renderCardsToVideoReel,
  type VideoAspectId,
  type VideoReelResult,
} from "../../domain/video-reel.ts";

const ASPECT_OPTIONS: Array<{ id: VideoAspectId; label: string }> = [
  { id: "9:16", label: "9:16 竖屏" },
  { id: "3:4", label: "3:4 小红书" },
  { id: "16:9", label: "16:9 横屏" },
];

export function VideoReelSection() {
  const [aspect, setAspect] = useState<VideoAspectId>("9:16");
  const pages = useStudioStore(state => state.cardPages);
  const [seconds, setSeconds] = useState(1.6);
  const revision = useRef(0);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<VideoReelResult | null>(null);
  const [error, setError] = useState("");
  const resultRef = useRef<VideoReelResult | null>(null);

  const replaceResult = (next: VideoReelResult | null) => {
    if (resultRef.current !== null) URL.revokeObjectURL(resultRef.current.blobUrl);
    resultRef.current = next;
    setResult(next);
  };

  const invalidate = () => {
    revision.current++;
    replaceResult(null);
    setBusy(false);
    setError("");
    setProgress(0);
  };

  useEffect(() => {
    const editor = useWorkshopStore.subscribe((next, previous) => {
      if (next.selectedDraftId !== previous.selectedDraftId || next.editorContent !== previous.editorContent ||
          next.editorTitle !== previous.editorTitle) invalidate();
    });
    const theme = useStudioStore.subscribe((next, previous) => {
      if (next.theme !== previous.theme) invalidate();
    });
    return () => {
      revision.current++;
      editor();
      theme();
      if (resultRef.current !== null) URL.revokeObjectURL(resultRef.current.blobUrl);
    };
  }, []);

  const generate = async () => {
    if (busy) return;
    const ticket = ++revision.current;
    setBusy(true);
    setError("");
    setProgress(0);
    replaceResult(null);
    try {
      if (!pages.length) await useStudioStore.getState().renderCard();
      if (ticket !== revision.current) return;
      const plan = planReel(useStudioStore.getState().cardPages, seconds);
      const video = await renderCardsToVideoReel(plan.map(item => item.src), aspect, value => {
        if (ticket === revision.current) setProgress(value);
      }, seconds);
      if (ticket !== revision.current) URL.revokeObjectURL(video.blobUrl);
      else replaceResult(video);
    } catch (caught) {
      if (ticket === revision.current) setError(caught instanceof Error ? caught.message : "短视频合成失败，请稍后再试。");
    } finally {
      if (ticket === revision.current) setBusy(false);
    }
  };

  return (
    <section className="video-reel-box" id="video-reel-section">
      <div className="video-reel-controls">
        <h4>图文短视频（.webm）</h4>
        <label className="field-inline">
          比例
          <select
            id="video-reel-aspect"
            className="select"
            value={aspect}
            disabled={busy}
            onChange={(event) => { invalidate(); setAspect(event.target.value as VideoAspectId); }}
          >
            {ASPECT_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field-inline">
          每页
          <select id="reel-seconds" className="select" value={seconds} disabled={busy}
            onChange={event => { invalidate(); setSeconds(Number(event.target.value)); }}>
            {[1.6, 4, 6].map(value => <option key={value} value={value}>{value} 秒</option>)}
          </select>
        </label>
        <button
          id="btn-generate-video"
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => void generate()}
        >
          {busy ? `合成中 ${Math.round(progress * 100)}%…` : "生成短视频"}
        </button>
      </div>

      <p className="video-reel-meta">本地合成无声视频，文字来自卡片。长段落建议每页停留 4–6 秒。</p>
      {pages.length > 0 && (
        <details id="reel-plan">
          <summary>核对分镜 · {pages.length} 页 · {(pages.length * seconds).toFixed(1)} 秒</summary>
          {[...pages].sort((a, b) => a.index - b.index).map(page => (
            <p key={page.index}>
              <strong>{(page.index * seconds).toFixed(1)}–{((page.index + 1) * seconds).toFixed(1)} 秒 · 第 {page.index + 1} 页</strong>
              <br />{page.sourceText || "无文字，请核对画面"}
            </p>
          ))}
        </details>
      )}
      {error.length > 0 ? (
        <p id="video-reel-status" className="video-reel-status is-error">
          {error}
        </p>
      ) : null}

      {result !== null ? (
        <div className="video-reel-output">
          <video
            id="video-reel-preview"
            className="video-reel-player"
            controls
            playsInline
            muted
            src={result.blobUrl}
          />
          <p id="video-reel-meta" className="video-reel-meta">
            {`${result.width}×${result.height} · ${Math.max(1, Math.round(result.bytes / 1024))} KB · ${(
              result.durationMs / 1000
            ).toFixed(1)} 秒 · ${result.slideCount} 张卡片`}
          </p>
          <a id="btn-download-video" className="btn small" href={result.blobUrl} download="mediadesk-reel.webm">
            下载 .webm
          </a>
        </div>
      ) : null}
    </section>
  );
}
