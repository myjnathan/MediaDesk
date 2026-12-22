import { useEffect, useRef, type RefObject } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Film,
  FolderOpen,
  ImagePlus,
  PencilLine,
  Save,
} from "lucide-react";
import { planProduction } from "../../shared/production-plan.ts";
import { count, pageAt, type Story } from "./art.ts";
import { PageCheck } from "./PageCheck.tsx";
import { StoryCopyPanel } from "./StoryCopyPanel.tsx";
import type { ClipData } from "./story-video.ts";
import { type WorkspaceMode, useStageBarStore } from "./studio-store.ts";

interface StoryStageProps {
  story: Story;
  images: string[];
  index: number;
  title: string;
  copy: string;
  need: number;
  mode: WorkspaceMode;
  active: boolean;
  web: boolean;
  busy: string;
  edit: boolean;
  detail: { title: string; caption: string };
  playing: boolean;
  clipData?: ClipData;
  reveal?: string;
  savedAt: string;
  delivery: boolean;
  locked: boolean;
  savedId: RefObject<string | undefined>;
  player: RefObject<HTMLVideoElement | null>;
  fileInput: RefObject<HTMLInputElement | null>;
  onChangeDetail(next: { title: string; caption: string }): void;
  onIndex(next: number): void;
  onSetPlaying(playing: boolean): void;
  onSetEdit(edit: boolean): void;
  onShowDelivery(show: boolean): void;
  onSave(): void;
  onStatus(message: string): void;
  onSetError(message: string): void;
  onMovie(): void;
  onReveal(): void;
  onImport(files: File[]): void;
  onMove(delta: number): void;
  onEditCurrent(): void;
  onToggleLock(): void;
  onVideo(voice: boolean): Promise<void>;
}

export function StoryStage({
  story,
  images,
  index,
  title,
  copy,
  need,
  mode,
  active,
  web,
  busy,
  edit,
  detail,
  playing,
  clipData,
  reveal,
  savedAt,
  delivery,
  locked,
  savedId,
  player,
  fileInput,
  onChangeDetail,
  onIndex,
  onSetPlaying,
  onSetEdit,
  onShowDelivery,
  onSave,
  onStatus,
  onSetError,
  onMovie,
  onReveal,
  onImport,
  onMove,
  onEditCurrent,
  onToggleLock,
  onVideo,
}: StoryStageProps) {
  const reader = mode === "C";
  const mp4 = planProduction(story.goal).format !== "images";
  const bar = useRef({ onMove, onEditCurrent, onToggleLock });
  bar.current = { onMove, onEditCurrent, onToggleLock };
  useEffect(() => {
    useStageBarStore.setState({
      move: (delta) => bar.current.onMove(delta),
      edit: () => bar.current.onEditCurrent(),
      toggleLock: () => bar.current.onToggleLock(),
    });
    return () => {
      useStageBarStore.setState({
        page: 0,
        pageCount: 0,
        locked: false,
        disabled: true,
        move: () => undefined,
        edit: () => undefined,
        toggleLock: () => undefined,
      });
    };
  }, []);
  useEffect(() => {
    useStageBarStore.setState({
      page: index,
      pageCount: story.pages.length,
      locked,
      disabled: !!busy || edit,
    });
  }, [index, story.pages.length, locked, busy, edit]);
  return (
    <>
      {!reader && (
        <header>
          <strong>{title}</strong>
          {active && !web && !busy && !playing && !edit && images.length > 0 && (
            <PageCheck report={onStatus} />
          )}
          <small className="save-state">
            {edit ? "编辑中 · 保存为新版本" : need ? "草稿已保存" : reveal ? "已保存 · " + savedAt : "未保存"}
          </small>
          {clipData && (
            <div className="md-switch">
              <button type="button" aria-pressed={!playing} disabled={edit || !!busy} onClick={() => onSetPlaying(false)}>图文</button>
              <button type="button" aria-pressed={playing} disabled={edit || !!busy} onClick={() => onSetPlaying(true)}>视频</button>
            </div>
          )}
        </header>
      )}
      <div className={web ? "md-output reading" : reader ? "md-output is-reader" : "md-output"}>
        <div className="md-art">
          <div className="story-board">
            {playing && clipData ? (
              <video
                ref={player}
                controls
                autoPlay
                muted={!clipData.voice}
                src={clipData.url}
                onTimeUpdate={(event) =>
                  onIndex(
                    Math.min(
                      images.length - 1,
                      pageAt(event.currentTarget.currentTime, clipData.seconds ?? 3, clipData.pageEnds),
                    ),
                  )
                }
                onEnded={() => onIndex(images.length - 1)}
              />
            ) : (
              images.length > 0 && (
                <>
                  <button
                    type="button"
                    disabled={edit || !!busy}
                    aria-label="上一页"
                    onClick={() => onIndex((index + 3) % 4)}
                  >
                    <ChevronLeft />
                  </button>
                  <img alt={"图文第" + (index + 1) + "页"} src={images[index]} />
                  <button
                    type="button"
                    disabled={edit || !!busy}
                    aria-label="下一页"
                    onClick={() => onIndex((index + 1) % 4)}
                  >
                    <ChevronRight />
                  </button>
                </>
              )
            )}
          </div>
          <div className="story-strip">
            {images.map((src, position) => (
              <button
                key={position}
                type="button"
                aria-label={"查看第" + (position + 1) + "页"}
                disabled={edit || !!busy}
                aria-pressed={index === position}
                onClick={() => {
                  onSetPlaying(false);
                  onIndex(position);
                  onSetEdit(false);
                }}
              >
                <img src={src} alt="" />
              </button>
            ))}
          </div>
        </div>
        <StoryCopyPanel
          story={story}
          title={title}
          copy={copy}
          reveal={reveal}
          savedAt={savedAt}
          delivery={delivery}
          edit={edit}
          busy={busy}
          preview={reader}
          savedId={savedId}
          onDelivery={onShowDelivery}
          onStatus={onStatus}
          onError={onSetError}
          onVideo={onVideo}
        />
      </div>
      {!reader && edit && (
        <div className="story-fields">
          <strong>第 {index + 1} 页</strong>
          <input
            disabled={!!busy}
            aria-label="页标题"
            maxLength={11}
            value={detail.title}
            onChange={(event) => onChangeDetail({ ...detail, title: event.target.value })}
          />
          <input
            disabled={!!busy}
            aria-label="页正文"
            maxLength={23}
            value={detail.caption}
            onChange={(event) => onChangeDetail({ ...detail, caption: event.target.value })}
          />
        </div>
      )}
      {!reader && (
        <footer>
          <small>{story.mode + " · " + count(copy) + " 字"}　{index + 1} / 4</small>
          {!edit && story.mode === "本地照片" && (
            <button type="button" disabled={!!busy} onClick={() => fileInput.current?.click()}>
              <ImagePlus size={16} />补照片
            </button>
          )}
          <input
            hidden
            ref={fileInput}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => {
              onImport(Array.from(event.target.files ?? []));
              event.target.value = "";
            }}
          />
          {edit ? (
            <button
              type="button"
              disabled={!!busy}
              onClick={() => {
                onSetEdit(false);
                onSetError("");
              }}
            >
              取消
            </button>
          ) : (
            <>
              <button type="button" disabled={!!busy} onClick={onEditCurrent}>
                <PencilLine size={15} />改稿
              </button>
              {!need && !clipData && !mp4 && (
                <button type="button" disabled={!!busy || images.length !== 4} onClick={onMovie} title="生成 12 秒无声 WebM 视频">
                  <Film size={16} />转视频
                </button>
              )}
              {reveal && (
                <button type="button" disabled={!!busy} onClick={onReveal}>
                  <FolderOpen size={16} />打开文件夹
                </button>
              )}
            </>
          )}
          <button className="story-dark" type="button" disabled={!!busy} title="保存 (⌘S)" onClick={onSave}>
            <Save size={16} />{edit ? "保存修改" : need ? "保存草稿" : "保存作品"}
          </button>
        </footer>
      )}
    </>
  );
}
