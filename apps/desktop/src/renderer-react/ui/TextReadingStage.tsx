import { useState } from "react";
import { Bookmark, CheckCircle2, Copy, Heart, MessageCircle, Pencil, Repeat2, Share } from "lucide-react";
import { useAppStore } from "../state/app-store.ts";
import { copyToClipboard } from "./clipboard.ts";

interface TextReadingStageProps {
  onEditText: () => void;
  onApprove: () => void;
}

type ReadKind = "single" | "thread";

export function TextReadingStage({ onEditText, onApprove }: TextReadingStageProps) {
  const doc = useAppStore((state) => state.doc);
  const account = useAppStore((state) => state.account);
  const showToast = useAppStore((state) => state.showToast);
  const [chosen, setChosen] = useState<ReadKind | null>(null);
  if (!doc) return null;

  const posts = doc.x.posts.length > 0 ? doc.x.posts : [doc.x.text];
  const active: ReadKind = chosen ?? (posts.length > 1 ? "thread" : "single");
  const lines = active === "thread" ? posts : [doc.x.text];
  const accountName = account?.currentName || "MediaDesk";
  const avatarChar = accountName.slice(0, 1) || "M";
  const handle = `@${account?.currentId || "mediadesk"}`;
  const approved = doc.x.approval === "approved";
  const copyText = lines.join("\n\n");

  return (
    <div className="wordView">
      <div className="readSwitch" role="tablist" aria-label="X 阅读方式">
        <button
          type="button"
          role="tab"
          aria-selected={active === "single"}
          className={active === "single" ? "current" : ""}
          onClick={() => setChosen("single")}
        >
          单帖
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={active === "thread"}
          className={active === "thread" ? "current" : ""}
          onClick={() => setChosen("thread")}
        >
          串帖
        </button>
      </div>
      <div className="readActions">
        <span className={approved ? "badge ok" : "badge"}>
          {approved ? `已核对 v${doc.x.revision}` : `待核对 v${doc.x.revision}`}
        </span>
        <button
          type="button"
          className="soft"
          onClick={() => void copyToClipboard(copyText, showToast, "已复制 X 英文文字。", "复制失败，请手动选择文字。")}
        >
          <Copy size={14} aria-hidden="true" />
          复制文字
        </button>
        <button type="button" className="soft" onClick={onEditText}>
          <Pencil size={14} aria-hidden="true" />
          编辑文字
        </button>
        <button type="button" className="soft" onClick={onApprove}>
          <CheckCircle2 size={14} aria-hidden="true" />
          审核当前版本
        </button>
      </div>
      <div className="readingPaper">
        {lines.map((text, index) => (
          <div className="tweet" key={index}>
            <div className="portrait">
              <span className="md-avatar" aria-hidden="true">{avatarChar}</span>
            </div>
            <div className="postBody">
              <div className="by">
                <b>{accountName}</b>
                <span>{handle}</span>
                <span className="fill" />
                {lines.length > 1 ? <span>{index + 1} / {lines.length}</span> : null}
              </div>
              <div className="postText">{text}</div>
              <div className="signals" aria-hidden="true">
                <MessageCircle size={17} strokeWidth={1.6} />
                <Repeat2 size={17} strokeWidth={1.6} />
                <Heart size={17} strokeWidth={1.6} />
                <Bookmark size={17} strokeWidth={1.6} />
                <Share size={17} strokeWidth={1.6} />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
