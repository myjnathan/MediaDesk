import type { RefObject } from "react";
import { Check, Copy } from "lucide-react";
import { planProduction } from "../../shared/production-plan.ts";
import { useCreatorAccountStore } from "../stores/creator-account-store.ts";
import { count, type Story } from "./art.ts";
import { Delivery } from "./Delivery.tsx";
import { BilingualLauncher } from "./BilingualLauncher.tsx";

interface StoryCopyPanelProps {
  story: Story;
  title: string;
  copy: string;
  reveal?: string;
  savedAt: string;
  delivery: boolean;
  edit: boolean;
  busy: string;
  preview: boolean;
  savedId: RefObject<string | undefined>;
  onDelivery(show: boolean): void;
  onStatus(message: string): void;
  onError(message: string): void;
  onVideo(voice: boolean): Promise<void>;
}

export function StoryCopyPanel({
  story,
  title,
  copy,
  reveal,
  savedAt,
  delivery,
  edit,
  busy,
  preview,
  savedId,
  onDelivery,
  onStatus,
  onError,
  onVideo,
}: StoryCopyPanelProps) {
  const identityName = useCreatorAccountStore((state) => state.account?.currentName ?? "默认账号");
  return (
    <section className={"md-copy" + (preview ? " md-reader-copy" : "")}>
      {preview ? (
        <div className="md-reader-identity" data-reader-identity>
          <span className="md-avatar-dot" aria-hidden="true">{identityName.slice(0, 1)}</span>
          <div>
            <strong>{identityName}</strong>
            <small>小红书预览</small>
          </div>
        </div>
      ) : (
        <div className="md-modes">
          <button type="button" aria-pressed={!delivery} onClick={() => onDelivery(false)}>文案</button>
          <button
            type="button"
            aria-pressed={delivery}
            disabled={!reveal || edit}
            onClick={() => onDelivery(true)}
          >
            制作与交付
          </button>
        </div>
      )}
      <div hidden={!preview && delivery}>
        <small>发布文案 · {count(copy)} 字</small>
        <h2>{title}</h2>
        <article>
          {copy.split("\n").map((line, lineIndex) => (
            <p key={lineIndex}>{line}</p>
          ))}
        </article>
        {!preview && (
          <button
            type="button"
            onClick={() => void navigator.clipboard.writeText(title + "\n\n" + copy)
              .then(() => onStatus("已复制标题和正文。"))
              .catch(() => onError("请选择文案手动复制。"))}
          >
            <Copy size={14} />复制文案
          </button>
        )}
        {!preview && story.notice && (
          <details>
            <summary>资料来源</summary>
            {story.notice}
          </details>
        )}
        {!preview && <BilingualLauncher />}
      </div>
      {!preview && (
        <div hidden={!delivery}>
          {reveal && (
            <div className="edition">
              <Check size={15} />已保存 · {title}
              <small>{savedAt} · 版本 {reveal.slice(-6)}</small>
            </div>
          )}
          {reveal && !edit && (
            <Delivery
              key={reveal}
              id={reveal}
              disabled={!!busy}
              preferred={planProduction(story.goal).format}
              lines={story.pages.map((page) => page.caption)}
              onVideo={onVideo}
            />
          )}
        </div>
      )}
      {preview && savedId.current === reveal && reveal && (
        <small className="md-reader-saved">已保存版本 {reveal.slice(-6)}</small>
      )}
    </section>
  );
}
