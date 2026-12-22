import { Bookmark, ChevronLeft, ChevronRight, Heart, Lock, MessageCircle, Unlock } from "lucide-react";
import { useAppStore } from "../state/app-store.ts";
import { cardDataUrl, renderCardSvg } from "./card-svg.ts";
import { copyToClipboard } from "./clipboard.ts";

interface CardStageProps {
  onEditCard: () => void;
  onEditCopy: () => void;
}

export function CardStage({ onEditCard, onEditCopy }: CardStageProps) {
  const doc = useAppStore((state) => state.doc);
  const mode = useAppStore((state) => state.mode);
  const rawIndex = useAppStore((state) => state.cardIndex);
  const setCardIndex = useAppStore((state) => state.setCardIndex);
  const reorderCard = useAppStore((state) => state.reorderCard);
  const lockCard = useAppStore((state) => state.lockCard);
  const account = useAppStore((state) => state.account);
  const showToast = useAppStore((state) => state.showToast);
  if (!doc) return null;

  const cards = doc.xhs.cards;
  const total = cards.length;
  const index = Math.min(Math.max(0, rawIndex), Math.max(0, total - 1));
  const card = cards[index];
  if (!card) return null;

  const imageFor = (position: number) => {
    const item = cards[position];
    return item ? cardDataUrl(renderCardSvg(item, position, total)) : "";
  };
  const currentImage = imageFor(index);
  const tagLine = doc.xhs.tags.map((tag) => `#${tag}`).join(" ");
  const accountName = account?.currentName || "MediaDesk";
  const avatarChar = accountName.slice(0, 1) || "M";
  const copyText = `${doc.xhs.title}\n\n${doc.xhs.body}\n\n${tagLine}`;
  const approved = doc.xhs.approval === "approved";

  const thumbs = (
    <div className="thumbs">
      {cards.map((item, position) => (
        <button
          type="button"
          key={item.id}
          className={position === index ? "sel" : ""}
          title={`第 ${position + 1} 页`}
          aria-label={`第 ${position + 1} 页`}
          onClick={() => setCardIndex(position)}
        >
          <img src={imageFor(position)} alt="" />
        </button>
      ))}
    </div>
  );

  const frame = (
    <div className="frame">
      <button type="button" title="上一页" aria-label="上一页" disabled={index <= 0} onClick={() => setCardIndex(index - 1)}>
        <ChevronLeft size={20} strokeWidth={1.8} aria-hidden="true" />
      </button>
      <div className="paper">
        <img src={currentImage} alt={`${card.title} ${card.caption}`} />
      </div>
      <button type="button" title="下一页" aria-label="下一页" disabled={index >= total - 1} onClick={() => setCardIndex(index + 1)}>
        <ChevronRight size={20} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </div>
  );

  const copyPanel = (
    <div className="copy">
      <div className="flex">
        <span>发布文案{approved ? " · 已核对" : ""}</span>
        <span className="fill" />
        <button
          type="button"
          className="soft"
          onClick={() => void copyToClipboard(copyText, showToast, "已复制发布文案。", "复制失败，请手动选择文字。")}
        >
          复制文案
        </button>
      </div>
      <h2>{doc.xhs.title}</h2>
      <p>{doc.xhs.body}</p>
      <div className="tags">{tagLine}</div>
      <button type="button" className="soft" onClick={onEditCopy}>编辑文案</button>
    </div>
  );

  if (mode === "C") {
    return (
      <div className="reader">
        <div className="gallery">
          {frame}
          {thumbs}
        </div>
        <div className="copy">
          <div className="identity">
            <span className="md-avatar" aria-hidden="true">{avatarChar}</span>
            <b>{accountName}</b>
            <span className="fill" />
            <small>小红书 预览</small>
          </div>
          <h2>{doc.xhs.title}</h2>
          <p>{doc.xhs.body}</p>
          <div className="tags">{tagLine}</div>
          <div className="signalsRow" aria-hidden="true">
            <Heart size={21} strokeWidth={1.6} />
            <MessageCircle size={21} strokeWidth={1.6} />
            <Bookmark size={21} strokeWidth={1.6} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="gallery">
        {frame}
        {thumbs}
      </div>
      {mode !== "B" ? copyPanel : null}
      {mode === "B" ? (
        <div className="focusTools" role="group" aria-label="专注编辑">
          <button type="button" title="页面前移" disabled={index <= 0} onClick={() => void reorderCard(card.id, -1)}>
            <ChevronLeft size={15} strokeWidth={1.8} aria-hidden="true" />
            前移
          </button>
          <button type="button" title="编辑当前页" onClick={onEditCard}>编辑当前页</button>
          <button type="button" title="页面后移" disabled={index >= total - 1} onClick={() => void reorderCard(card.id, 1)}>
            后移
            <ChevronRight size={15} strokeWidth={1.8} aria-hidden="true" />
          </button>
          <button
            type="button"
            title={card.locked ? "解锁本页标题" : "锁定本页标题，限制对话改写"}
            onClick={() => void lockCard(card.id, !card.locked)}
          >
            {card.locked ? <Lock size={14} strokeWidth={1.8} aria-hidden="true" /> : <Unlock size={14} strokeWidth={1.8} aria-hidden="true" />}
            {card.locked ? "解锁标题" : "锁定标题"}
          </button>
        </div>
      ) : null}
    </>
  );
}
