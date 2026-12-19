import { useEffect, useRef, useState, type ReactElement } from "react";
import { Check, Download, Film, FolderPlus, Image, Sparkles, X } from "lucide-react";
import type {
  AgentAttachment,
  AgentImageAttachment,
  AgentStoryboardAttachment,
  AgentVideoAspectId,
} from "../../../../../../packages/core/src/agent/multimodal-tools.ts";
import type { MediaAssetView, MediaImportResponse } from "../../../shared/ipc-contract.ts";
import { escapeAltText } from "../../../shared/ipc-contract.ts";
import { renderCardsToVideoReel, type VideoReelResult } from "../../domain/video-reel.ts";
import { call, errorText } from "../../ipc.ts";
import { useMediaStore } from "../../stores/media-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";

export interface ChatMediaGalleryProps {
  attachments: readonly AgentAttachment[];
  onOpenAiConfig?: () => void;
}

const SOURCE_LABELS: Record<AgentImageAttachment["source"], string> = {
  "local-card": "本地卡片",
  "local-cover": "本地封面",
  "ai-image": "AI 绘画",
  "local-fallback": "本地降级",
};

function stripDataUrlBase64(dataUrl: string | undefined): string | null {
  if (!dataUrl) return null;
  const idx = dataUrl.indexOf(";base64,");
  return idx >= 0 ? dataUrl.slice(idx + 8) : null;
}

function downloadDataUrlImage(item: AgentImageAttachment): boolean {
  const base64 = stripDataUrlBase64(item.dataUrl);
  if (!base64) return false;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: item.mime }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = item.suggestedFileName;
  anchor.click();
  URL.revokeObjectURL(url);
  return true;
}

export function ChatMediaGallery({ attachments, onOpenAiConfig }: ChatMediaGalleryProps): ReactElement | null {
  const [lightbox, setLightbox] = useState<AgentImageAttachment | null>(null);
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});
  const [savingIds, setSavingIds] = useState<Record<string, boolean>>({});
  const [aspects, setAspects] = useState<Record<string, AgentVideoAspectId>>({});
  const [reels, setReels] = useState<Record<string, VideoReelResult>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const blobUrlsRef = useRef<Record<string, string>>({});
  const savedAssetsRef = useRef<Record<string, MediaAssetView>>({});

  useEffect(() => {
    const urls = blobUrlsRef.current;
    return () => {
      for (const url of Object.values(urls)) URL.revokeObjectURL(url);
    };
  }, []);

  useEffect(() => {
    if (!lightbox) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLightbox(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightbox]);

  if (attachments.length === 0) return null;
  const imageItems = attachments.filter((att): att is AgentImageAttachment => att.kind === "image");
  const storyboards = attachments.filter((att): att is AgentStoryboardAttachment => att.kind === "storyboard");
  const fallbackReason = attachments.find((att) => Boolean(att.fallbackReason))?.fallbackReason;

  const importItem = async (item: AgentImageAttachment): Promise<MediaAssetView | null> => {
    const cached = savedAssetsRef.current[item.id];
    if (cached) return cached;
    const base64 = stripDataUrlBase64(item.dataUrl);
    if (!base64) return null;
    const response = await call<MediaImportResponse>("media:import", {
      fileName: item.suggestedFileName, base64, folder: item.suggestedFolder ?? "Pi助手生成",
      tags: item.suggestedTags ?? ["Pi助手"], alt: item.title,
    });
    savedAssetsRef.current[item.id] = response.asset;
    setSavedIds((prev) => ({ ...prev, [item.id]: true }));
    return response.asset;
  };

  const saveOne = async (item: AgentImageAttachment) => {
    if (!stripDataUrlBase64(item.dataUrl) || savedIds[item.id] || savingIds[item.id]) return;
    setSavingIds((prev) => ({ ...prev, [item.id]: true }));
    setStatusMsg(null);
    try { await importItem(item); void useMediaStore.getState().refresh(); } catch (error) {
      setStatusMsg(`入库失败：${errorText(error)}`);
    } finally {
      setSavingIds((prev) => ({ ...prev, [item.id]: false }));
    }
  };

  const insertIntoDraft = async (item: AgentImageAttachment) => {
    const workshop = useWorkshopStore.getState();
    if (!workshop.selectedDraftId) return setStatusMsg("请先选择草稿再插入图片");
    setStatusMsg(null);
    try {
      const asset = await importItem(item);
      if (!asset) return setStatusMsg("当前预览暂不支持插入草稿");
      const image = `![${escapeAltText(asset.alt || item.title)}](${asset.ref})`;
      const current = workshop.editorContent;
      const next = current.trim().length > 0 ? `${current.trimEnd()}\n\n${image}` : image;
      workshop.updateEditor(next, workshop.editorTitle);
      void useMediaStore.getState().refresh();
      setStatusMsg("已插入当前草稿");
    } catch (error) {
      setStatusMsg(`插入草稿失败：${errorText(error)}`);
    }
  };

  const synthesize = async (key: string, dataUrls: readonly string[], aspect: AgentVideoAspectId) => {
    if (dataUrls.length === 0 || busyKey !== null) return;
    setBusyKey(key);
    setProgressPct(0);
    setStatusMsg(null);
    try {
      const reel = await renderCardsToVideoReel(dataUrls, aspect, (r) => setProgressPct(Math.round(r * 100)));
      const previous = blobUrlsRef.current[key];
      if (previous) URL.revokeObjectURL(previous);
      blobUrlsRef.current[key] = reel.blobUrl;
      setReels((prev) => ({ ...prev, [key]: reel }));
    } catch (error) {
      setStatusMsg(`视频合成失败：${errorText(error)}`);
    } finally {
      setBusyKey(null);
    }
  };

  const batchDataUrls = imageItems.map((i) => i.dataUrl).filter((u): u is string => Boolean(u));
  const batchReel = reels.batch;

  return (
    <div className="chat-media-gallery" data-testid="chat-media-gallery">
      {fallbackReason ? (
        <div className="chat-media-fallback-banner" role="status">
          <Sparkles aria-hidden="true" size={14} strokeWidth={1.8} />
          <span>{fallbackReason}</span>
          {onOpenAiConfig ? (
            <button type="button" className="chat-media-btn" onClick={onOpenAiConfig}>去配置生图模型</button>
          ) : null}
        </div>
      ) : null}

      {imageItems.length >= 2 ? (
        <div className="chat-media-actions">
          <button
            type="button"
            className="chat-media-btn"
            onClick={() => void Promise.all(imageItems.map((item) => saveOne(item)))}
          >
            <FolderPlus aria-hidden="true" size={13} strokeWidth={1.8} />
            <span>全部存到素材库</span>
          </button>
          <button
            type="button"
            className="chat-media-btn"
            disabled={batchDataUrls.length === 0 || busyKey !== null}
            onClick={() => void synthesize("batch", batchDataUrls, "3:4")}
          >
            <Film aria-hidden="true" size={13} strokeWidth={1.8} />
            <span>{busyKey === "batch" ? `合成中 ${progressPct}%` : "一键合成 .webm 短视频"}</span>
          </button>
        </div>
      ) : null}

      {batchReel ? (
        <div className="chat-media-card">
          <video className="chat-media-video" controls playsInline muted preload="metadata" src={batchReel.blobUrl} />
          <div className="chat-media-actions">
            <a className="chat-media-btn" href={batchReel.blobUrl} download="mediadesk-cards.webm">
              <Download aria-hidden="true" size={13} strokeWidth={1.8} /><span>下载 .webm</span>
            </a>
          </div>
        </div>
      ) : null}

      {imageItems.map((item) => (
        <figure key={item.id} className="chat-media-card">
          <button type="button" className="chat-media-thumb-btn" aria-label={`预览 ${item.title}`} onClick={() => setLightbox(item)}>
            <img className="chat-media-thumb" src={item.dataUrl ?? item.fileUrl} alt={item.title} loading="lazy" />
          </button>
          <figcaption className="chat-media-meta">
            <span className="chat-media-title" title={item.title}>
              <Image aria-hidden="true" size={12} strokeWidth={1.8} /><span>{item.title}</span>
            </span>
            <span className="chat-media-badge">
              {item.width}×{item.height} · {item.providerLabel ?? SOURCE_LABELS[item.source]}
            </span>
          </figcaption>
          <div className="chat-media-actions">
            <button
              type="button"
              className="chat-media-btn"
              disabled={!item.dataUrl || Boolean(savedIds[item.id]) || Boolean(savingIds[item.id])}
              onClick={() => void saveOne(item)}
            >
              {savedIds[item.id] ? <Check aria-hidden="true" size={13} strokeWidth={2} /> : <FolderPlus aria-hidden="true" size={13} strokeWidth={1.8} />}
              <span>{savedIds[item.id] ? "已入库 ✓" : "存到素材库"}</span>
            </button>
            <button
              type="button"
              className="chat-media-btn"
              data-testid="btn-chat-media-insert"
              disabled={!item.dataUrl || !selectedDraftId}
              onClick={() => void insertIntoDraft(item)}
            >
              <Image aria-hidden="true" size={13} strokeWidth={1.8} /><span>插入草稿</span>
            </button>
            <button
              type="button"
              className="chat-media-btn"
              disabled={!item.dataUrl}
              onClick={() => {
                if (!downloadDataUrlImage(item)) setStatusMsg("当前预览暂不支持直接下载");
              }}
            >
              <Download aria-hidden="true" size={13} strokeWidth={1.8} /><span>下载 PNG</span>
            </button>
          </div>
        </figure>
      ))}

      {storyboards.map((board) => {
        const aspect = aspects[board.id] ?? board.aspect;
        const slideUrls = board.slides.map((s) => s.dataUrl).filter((u): u is string => Boolean(u));
        const reel = reels[board.id];
        return (
          <div key={board.id} className="chat-storyboard-card">
            <div className="chat-media-meta">
              <span className="chat-media-title"><Film aria-hidden="true" size={13} strokeWidth={1.8} /><span>{board.title}</span></span>
              <span className="chat-media-badge">{board.slides.length} 镜 · {board.secondsPerSlide}s/镜</span>
            </div>
            <div className="chat-storyboard-strip">
              {board.slides.map((slide) => (
                <div key={`${board.id}-${slide.index}`} className="chat-storyboard-slide">
                  <img className="chat-media-thumb" src={slide.dataUrl ?? slide.fileUrl} alt={slide.heading} loading="lazy" />
                  <span className="chat-media-badge">#{slide.index + 1} {slide.heading}</span>
                  {slide.voiceover ? <p className="chat-media-caption">{slide.voiceover}</p> : null}
                </div>
              ))}
            </div>
            <div className="chat-media-actions">
              <select
                className="chat-media-select"
                aria-label="短视频比例"
                value={aspect}
                onChange={(e) => setAspects((prev) => ({ ...prev, [board.id]: e.target.value as AgentVideoAspectId }))}
              >
                <option value="9:16">9:16 竖屏</option>
                <option value="3:4">3:4 图文</option>
                <option value="16:9">16:9 横屏</option>
              </select>
              <button
                type="button"
                className="chat-media-btn"
                data-testid="btn-synthesize-storyboard"
                disabled={slideUrls.length === 0 || busyKey !== null}
                onClick={() => void synthesize(board.id, slideUrls, aspect)}
              >
                <Film aria-hidden="true" size={13} strokeWidth={1.8} />
                <span>{busyKey === board.id ? `合成中 ${progressPct}%` : "一键合成 .webm 短视频"}</span>
              </button>
              {reel ? (
                <a className="chat-media-btn" href={reel.blobUrl} download="mediadesk-storyboard.webm">
                  <Download aria-hidden="true" size={13} strokeWidth={1.8} /><span>下载 .webm</span>
                </a>
              ) : null}
            </div>
            {reel ? <video className="chat-media-video" controls playsInline muted preload="metadata" src={reel.blobUrl} /> : null}
          </div>
        );
      })}

      {statusMsg ? <p className="chat-media-status" role="alert">{statusMsg}</p> : null}
      {lightbox ? (
        <div className="chat-media-lightbox" role="dialog" aria-modal="true" aria-label={lightbox.title} onClick={() => setLightbox(null)}>
          <div className="chat-media-lightbox-body" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="chat-media-btn" aria-label="关闭预览" onClick={() => setLightbox(null)}>
              <X aria-hidden="true" size={14} strokeWidth={2} /><span>关闭</span>
            </button>
            <img className="chat-media-lightbox-img" src={lightbox.dataUrl ?? lightbox.fileUrl} alt={lightbox.title} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
