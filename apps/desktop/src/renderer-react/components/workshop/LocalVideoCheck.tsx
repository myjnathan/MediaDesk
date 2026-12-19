import { useCallback, useEffect, useRef, useState, type ChangeEvent, type SyntheticEvent } from "react";
type Meta = { width: number; height: number; duration: number };
function formatDuration(seconds: number) {
  const total = Math.floor(seconds), h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60), s = total % 60;
  const mm = String(m).padStart(2, "0"), ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
export function LocalVideoCheck() {
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(true);
  const [showGuide, setShowGuide] = useState(false);
  const [ready, setReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const videoUrlRef = useRef<string | null>(null);
  const coverUrlRef = useRef<string | null>(null);
  const captureSeq = useRef(0);
  const clearCover = useCallback(() => {
    captureSeq.current += 1;
    if (coverUrlRef.current) URL.revokeObjectURL(coverUrlRef.current);
    coverUrlRef.current = null;
    setCoverUrl(null);
  }, []);
  const closeVideo = () => {
    clearCover();
    setMeta(null); setError(null); setReady(false); setPaused(true); setShowGuide(false);
    if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
    videoUrlRef.current = null; setVideoUrl(null);
  };
  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = "";
    closeVideo();
    const nextUrl = URL.createObjectURL(file);
    videoUrlRef.current = nextUrl; setVideoUrl(nextUrl);
  };
  const handleMetadata = (event: SyntheticEvent<HTMLVideoElement>) => {
    const { videoWidth: width, videoHeight: height, duration } = event.currentTarget;
    if (event.currentTarget.error) return;
    setMeta(width > 0 && height > 0 && duration > 0 ? { width, height, duration } : null);
  };
  const handleCapture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) { setError("当前视频尚未准备好，暂时无法抓取画面。"); return; }
    const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) { setError("当前环境无法创建画布，无法抓取封面。"); return; }
    context.drawImage(video, 0, 0, width, height);
    const seq = ++captureSeq.current;
    canvas.toBlob((blob) => {
      if (seq !== captureSeq.current) return;
      if (!blob) { setError("封面生成失败，请稍后重试。"); return; }
      if (coverUrlRef.current) URL.revokeObjectURL(coverUrlRef.current);
      const nextCover = URL.createObjectURL(blob);
      coverUrlRef.current = nextCover; setCoverUrl(nextCover); setError(null);
    }, "image/png");
  };
  useEffect(() => () => {
    captureSeq.current += 1;
    if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
    if (coverUrlRef.current) URL.revokeObjectURL(coverUrlRef.current);
  }, []);
  return (
    <section className="video-reel-box">
      <label htmlFor="local-video-input">选择本地视频</label>
      <input id="local-video-input" type="file" accept="video/*" onChange={handleFile} />
      {videoUrl && <button type="button" className="btn small" id="close-local-video" onClick={closeVideo}>移除预览</button>}
      {videoUrl && <div className="local-video-frame">
        <video key={videoUrl} ref={videoRef} id="local-video-player" className="local-video-player" src={videoUrl ?? undefined}
          controls={!(paused && showGuide)} playsInline preload="auto" onDurationChange={handleMetadata} onLoadedMetadata={handleMetadata}
          onLoadedData={() => { setReady(true); setError(null); }}
          onPlay={() => setPaused(false)} onPause={() => setPaused(true)}
          onError={() => { setReady(false); clearCover(); setMeta(null); setError("无法读取该视频，请换一个本地视频文件。"); }} />
        {paused && showGuide && <div id="local-video-guide" className="local-video-guide" aria-hidden="true" />}
      </div>}
      {meta && (
        <p id="local-video-meta" className="video-reel-meta">
          {meta.width}×{meta.height} · 时长 {Number.isFinite(meta.duration) ? formatDuration(meta.duration) : "待解析"} · {meta.width > meta.height ? "横屏" : meta.width < meta.height ? "竖屏" : "方形"}
        </p>
      )}
      {error && <p id="local-video-error" className="video-reel-meta" role="alert">{error}</p>}
      {ready && <div className="button-row wrap">
        <button type="button" className="btn small" disabled={!paused || !videoUrl}
          onClick={() => setShowGuide((value) => !value)} aria-pressed={paused && showGuide}>
          {paused && showGuide ? "隐藏参考安全框" : "显示参考安全框"}
        </button>
        <button type="button" id="local-video-cover" className="btn small" disabled={!ready} onClick={handleCapture}>抓取当前帧</button>
        {coverUrl && <a className="btn small" href={coverUrl} download="local-video-cover.png">下载 PNG</a>}
      </div>}
      {coverUrl && <img id="local-cover-preview" src={coverUrl} alt="本地视频封面预览" />}
      <p className="video-reel-meta">仅本地预览。播放检查声音，暂停核对字幕。参考框不代表平台规格。</p>
    </section>
  );
}
