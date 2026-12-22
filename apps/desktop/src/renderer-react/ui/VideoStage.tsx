import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Film, Volume2, VolumeX } from "lucide-react";
import type { BilingualVideoMeta } from "../../shared/bilingual.ts";
import { call, errorText } from "../ipc.ts";
import { useAppStore } from "../state/app-store.ts";
import { cardDataUrl, renderCardSvg } from "./card-svg.ts";

export function VideoStage() {
  const doc = useAppStore((state) => state.doc);
  const cardIndex = useAppStore((state) => state.cardIndex);
  const setCardIndex = useAppStore((state) => state.setCardIndex);
  const renderVideo = useAppStore((state) => state.renderVideo);
  const busy = useAppStore((state) => state.busy);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [meta, setMeta] = useState<BilingualVideoMeta | null>(null);
  const [muted, setMuted] = useState(true);
  const [mask, setMask] = useState(false);
  const [note, setNote] = useState("");
  const urlRef = useRef<string | null>(null);

  const docId = doc?.id ?? "";
  const revision = doc?.xhs.revision ?? 0;

  useEffect(() => {
    let live = true;
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    setVideoUrl(null);
    setMeta(null);
    setNote("");
    if (!docId) return () => { live = false; };
    void (async () => {
      try {
        const stored = await call<{ video: Uint8Array; meta: BilingualVideoMeta } | null>("studio:works", {
          op: "bilingual-video-read",
          id: docId,
        });
        if (!live) return;
        if (!stored) {
          setNote("尚未生成视频。");
          return;
        }
        const url = URL.createObjectURL(new Blob([new Uint8Array(stored.video)], { type: "video/mp4" }));
        urlRef.current = url;
        setVideoUrl(url);
        setMeta(stored.meta);
      } catch (error) {
        if (live) setNote(errorText(error));
      }
    })();
    return () => { live = false; };
  }, [docId, revision]);

  useEffect(() => () => {
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
  }, []);

  if (!doc) return null;
  const cards = doc.xhs.cards;
  const total = cards.length;
  const index = Math.min(Math.max(0, cardIndex), Math.max(0, total - 1));
  const card = cards[index];
  const preview = card ? cardDataUrl(renderCardSvg(card, index, total)) : "";
  const metaText = meta
    ? `${meta.width}×${meta.height} · ${meta.fps} fps · ${meta.frames} 帧 · ${meta.seconds} 秒`
    : "";

  async function generate() {
    setNote("正在生成 3:4 视频…");
    const result = await renderVideo(3);
    if (!result) {
      setNote(useAppStore.getState().error || "视频生成失败，请稍后重试。");
      return;
    }
    const bytes = new Uint8Array(result.video);
    const url = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = url;
    setVideoUrl(url);
    setMeta(result.meta);
    setNote("");
  }

  return (
    <div className="theatre">
      {videoUrl ? (
        <video className="videoScreen" src={videoUrl} controls muted={muted} playsInline loop />
      ) : (
        <div className="videoPreview">
          {card ? <img src={preview} alt={`${card.title} ${card.caption}`} /> : null}
          {mask ? (
            <div className="mask" aria-hidden="true">
              <span className="safe" />
              <span className="bottom" />
              <span className="side" />
              <small>安全区 · 底部/右侧为平台 UI 遮挡区</small>
            </div>
          ) : null}
        </div>
      )}
      {!videoUrl && total > 0 ? (
        <div className="strip">
          {cards.map((item, position) => (
            <button
              type="button"
              key={item.id}
              className={position === index ? "sel" : ""}
              title={`第 ${position + 1} 页`}
              aria-label={`第 ${position + 1} 页`}
              onClick={() => setCardIndex(position)}
            >
              <img src={cardDataUrl(renderCardSvg(item, position, total))} alt="" />
            </button>
          ))}
        </div>
      ) : null}
      <div className="player">
        <button type="button" className="soft" aria-pressed={muted} title="静音预览" onClick={() => setMuted((value) => !value)}>
          {muted ? <VolumeX size={15} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
          {muted ? "静音预览" : "取消静音"}
        </button>
        <button type="button" className="soft" aria-pressed={mask} title="平台遮罩" onClick={() => setMask((value) => !value)}>
          {mask ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
          {mask ? "隐藏遮罩" : "平台遮罩"}
        </button>
        <button type="button" className="primary" disabled={busy} onClick={() => void generate()}>
          <Film size={15} aria-hidden="true" />
          {busy ? "生成中…" : "生成视频"}
        </button>
      </div>
      <small>{metaText || note || "3:4 本地视频，生成后逐帧核对。"}</small>
    </div>
  );
}
