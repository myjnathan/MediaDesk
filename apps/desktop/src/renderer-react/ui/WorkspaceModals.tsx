import { useState } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import type { BilingualDocument, BilingualEditionName } from "../../shared/bilingual.ts";
import { useAppStore } from "../state/app-store.ts";
import { Dialog } from "./Dialog.tsx";
import { cardDataUrl, renderCardSvg } from "./card-svg.ts";

export type WorkspaceModal =
  | { kind: "card" }
  | { kind: "copy" }
  | { kind: "x" }
  | { kind: "approve"; edition: BilingualEditionName }
  | null;

interface HostProps {
  modal: WorkspaceModal;
  onClose: () => void;
}

export function WorkspaceModalHost({ modal, onClose }: HostProps) {
  const doc = useAppStore((state) => state.doc);
  if (!modal || !doc) return null;
  if (modal.kind === "card") return <CardEditModal doc={doc} onClose={onClose} />;
  if (modal.kind === "copy") return <CopyEditModal doc={doc} onClose={onClose} />;
  if (modal.kind === "x") return <XEditModal doc={doc} onClose={onClose} />;
  return <ApproveModal doc={doc} edition={modal.edition} onClose={onClose} />;
}

function CardEditModal({ doc, onClose }: { doc: BilingualDocument; onClose: () => void }) {
  const rawIndex = useAppStore((state) => state.cardIndex);
  const editXhsCard = useAppStore((state) => state.editXhsCard);
  const busy = useAppStore((state) => state.busy);
  const error = useAppStore((state) => state.error);
  const cards = doc.xhs.cards;
  const index = Math.min(Math.max(0, rawIndex), Math.max(0, cards.length - 1));
  const card = cards[index];
  const [title, setTitle] = useState(card?.title ?? "");
  const [caption, setCaption] = useState(card?.caption ?? "");
  if (!card) return null;
  const preview = cardDataUrl(renderCardSvg({ ...card, title, caption }, index, cards.length));

  async function save() {
    const next = await editXhsCard(card.id, { title, caption });
    if (next) onClose();
  }

  return (
    <Dialog title={`编辑第 ${index + 1} 页`} onClose={onClose}>
      <div className="editTop">
        <img src={preview} alt={`第 ${index + 1} 页预览`} />
        <div>修改会保存为新版本，历史旧稿可从「历史版本」恢复。</div>
      </div>
      <label className="field">
        标题（2 至 11 字）
        <input value={title} maxLength={11} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label className="field">
        配文（8 至 23 字，单句）
        <textarea rows={3} value={caption} maxLength={23} onChange={(event) => setCaption(event.target.value)} />
      </label>
      {error ? <p role="alert" className="md-error">{error}</p> : null}
      <div className="actions">
        <button type="button" className="soft" onClick={onClose}>取消</button>
        <span className="fill" />
        <button type="button" className="primary" disabled={busy || !title.trim() || !caption.trim()} onClick={() => void save()}>
          <Check size={15} aria-hidden="true" />
          保存修改
        </button>
      </div>
    </Dialog>
  );
}

function CopyEditModal({ doc, onClose }: { doc: BilingualDocument; onClose: () => void }) {
  const editXhsCopy = useAppStore((state) => state.editXhsCopy);
  const busy = useAppStore((state) => state.busy);
  const error = useAppStore((state) => state.error);
  const [deckTitle, setDeckTitle] = useState(doc.xhs.title);
  const [body, setBody] = useState(doc.xhs.body);
  const [tagText, setTagText] = useState(doc.xhs.tags.join(" "));

  async function save() {
    const tags = tagText.split(/[\s,，、]+/).map((tag) => tag.replace(/^#+/, "").trim()).filter(Boolean);
    const next = await editXhsCopy({ deckTitle, body, tags });
    if (next) onClose();
  }

  return (
    <Dialog title="编辑发布文案" onClose={onClose}>
      <label className="field">
        发布标题（1 至 40 字）
        <input value={deckTitle} maxLength={40} onChange={(event) => setDeckTitle(event.target.value)} />
      </label>
      <label className="field">
        正文（不超过 180 字）
        <textarea rows={6} value={body} onChange={(event) => setBody(event.target.value)} />
      </label>
      <label className="field">
        话题（空格分隔，1 至 8 个）
        <input value={tagText} onChange={(event) => setTagText(event.target.value)} />
      </label>
      {error ? <p role="alert" className="md-error">{error}</p> : null}
      <div className="actions">
        <button type="button" className="soft" onClick={onClose}>取消</button>
        <span className="fill" />
        <button type="button" className="primary" disabled={busy || !deckTitle.trim() || !body.trim()} onClick={() => void save()}>
          <Check size={15} aria-hidden="true" />
          保存修改
        </button>
      </div>
    </Dialog>
  );
}

function XEditModal({ doc, onClose }: { doc: BilingualDocument; onClose: () => void }) {
  const editXText = useAppStore((state) => state.editXText);
  const busy = useAppStore((state) => state.busy);
  const error = useAppStore((state) => state.error);
  const [text, setText] = useState(doc.x.text);
  const [posts, setPosts] = useState<string[]>(doc.x.posts.length > 0 ? doc.x.posts : [doc.x.text]);

  function updatePost(index: number, value: string) {
    setPosts((prev) => prev.map((post, i) => (i === index ? value : post)));
  }
  function addPost() {
    setPosts((prev) => (prev.length >= 8 ? prev : [...prev, ""]));
  }
  function removePost(index: number) {
    setPosts((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)));
  }
  async function save() {
    const cleaned = posts.map((post) => post.trim()).filter(Boolean);
    const next = await editXText({ text, posts: cleaned });
    if (next) onClose();
  }

  return (
    <Dialog title="编辑 X 英文" onClose={onClose}>
      <label className="field">
        主帖（英文，不含汉字）
        <textarea rows={5} value={text} onChange={(event) => setText(event.target.value)} />
      </label>
      <div className="field">
        串帖（1 至 8 段英文）
        {posts.map((post, index) => (
          <div className="postRow" key={index}>
            <textarea
              rows={3}
              value={post}
              aria-label={`第 ${index + 1} 段串帖`}
              onChange={(event) => updatePost(index, event.target.value)}
            />
            <button
              type="button"
              className="soft"
              disabled={posts.length <= 1}
              aria-label={`删除第 ${index + 1} 段`}
              title="删除这一段"
              onClick={() => removePost(index)}
            >
              <Trash2 size={14} aria-hidden="true" />
            </button>
          </div>
        ))}
        <button type="button" className="soft" disabled={posts.length >= 8} onClick={addPost}>
          <Plus size={14} aria-hidden="true" />
          添加一段
        </button>
      </div>
      {error ? <p role="alert" className="md-error">{error}</p> : null}
      <div className="actions">
        <button type="button" className="soft" onClick={onClose}>取消</button>
        <span className="fill" />
        <button type="button" className="primary" disabled={busy || !text.trim()} onClick={() => void save()}>
          <Check size={15} aria-hidden="true" />
          保存修改
        </button>
      </div>
    </Dialog>
  );
}

function ApproveModal({ doc, edition, onClose }: { doc: BilingualDocument; edition: BilingualEditionName; onClose: () => void }) {
  const approveEdition = useAppStore((state) => state.approveEdition);
  const busy = useAppStore((state) => state.busy);
  const error = useAppStore((state) => state.error);
  const current = edition === "x" ? doc.x : doc.xhs;
  const approved = current.approval === "approved";
  const isXhs = edition === "xhs";

  async function approve() {
    const next = await approveEdition(edition, current.revision);
    if (next) onClose();
  }

  return (
    <Dialog title={isXhs ? "审核小红书当前版本" : "审核 X 英文当前版本"} onClose={onClose}>
      <p>仅确认当前版本 v{current.revision}，不会发布或上传。</p>
      {isXhs ? (
        <>
          <div className="strip">
            {doc.xhs.cards.map((card, index) => (
              <img key={card.id} src={cardDataUrl(renderCardSvg(card, index, doc.xhs.cards.length))} alt={`第 ${index + 1} 页`} />
            ))}
          </div>
          <h3>{doc.xhs.title}</h3>
          <p>{doc.xhs.body}</p>
          <p>{doc.xhs.tags.map((tag) => `#${tag}`).join(" ")}</p>
        </>
      ) : (
        <>
          <h3>主帖</h3>
          <p>{doc.x.text}</p>
          <h3>{doc.x.posts.length === 1 ? "单帖" : `串帖（${doc.x.posts.length} 段）`}</h3>
          {doc.x.posts.map((post, index) => (
            <p key={index}>{index + 1}. {post}</p>
          ))}
        </>
      )}
      {error ? <p role="alert" className="md-error">{error}</p> : null}
      <p>{approved ? "当前版本已核对。" : "改稿后会回到待核对，旧审核不会沿用。"}</p>
      <div className="actions">
        <button type="button" className="soft" onClick={onClose}>稍后</button>
        <span className="fill" />
        <button type="button" className="primary" disabled={busy || approved} onClick={() => void approve()}>
          <Check size={15} aria-hidden="true" />
          {approved ? "已核对" : "确认此版"}
        </button>
      </div>
    </Dialog>
  );
}
