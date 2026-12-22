import { useMemo, useState } from "react";
import {
  ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, History, Lock, LockOpen, PencilLine,
} from "lucide-react";
import { renderLesson } from "../../../../../scripts/factory/render-lesson.mjs";
import type {
  BilingualDocument, BilingualXContent, BilingualXhsContent, BilingualXhsEdition, BilingualXEdition,
} from "../../shared/bilingual.ts";
import { useBilingualStore, type BilingualTab } from "./bilingual-store.ts";
import { BilingualDelivery } from "./Delivery.tsx";
import { VideoStage } from "./VideoStage.tsx";
import { XTextPreview } from "./XTextPreview.tsx";
import "./bilingual.css";

const TABS: ReadonlyArray<{ id: BilingualTab; label: string }> = [
  { id: "xhs", label: "小红书中文" },
  { id: "x", label: "X 英文" },
  { id: "video", label: "代码短片" },
  { id: "delivery", label: "本地交接" },
];

function cardImages(cards: BilingualXhsEdition["cards"]): string[] {
  try {
    return renderLesson(cards).map((svg: string) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg));
  } catch {
    return [];
  }
}

function EditionHistory({
  edition, doc, busy, onRestore,
}: {
  edition: "xhs" | "x";
  doc: BilingualDocument;
  busy: string;
  onRestore(revision: number): void;
}) {
  const state: BilingualXhsEdition | BilingualXEdition = edition === "xhs" ? doc.xhs : doc.x;
  const entries = [...state.history].sort((a, b) => b.revision - a.revision);
  if (!entries.length) return <small className="bl-history-empty">首次修改后可在这里恢复旧稿。</small>;
  return (
    <div className="bl-history">
      {entries.map(entry => {
        const snippet = edition === "xhs"
          ? (entry.content as BilingualXhsContent).title
          : (entry.content as BilingualXContent).text.slice(0, 42);
        return (
          <div key={entry.revision} className="bl-history-row">
            <small>v{entry.revision} · {snippet}</small>
            <button type="button" disabled={Boolean(busy)} onClick={() => onRestore(entry.revision)}>
              恢复 v{entry.revision}
            </button>
          </div>
        );
      })}
    </div>
  );
}

function XhsPanel({ doc, busy }: { doc: BilingualDocument; busy: string }) {
  const cardIndex = useBilingualStore((s) => s.cardIndex);
  const setCardIndex = useBilingualStore((s) => s.setCardIndex);
  const editEdition = useBilingualStore((s) => s.editEdition);
  const reorderCard = useBilingualStore((s) => s.reorderCard);
  const setCardLock = useBilingualStore((s) => s.setCardLock);
  const restoreVersion = useBilingualStore((s) => s.restoreVersion);
  const approveEdition = useBilingualStore((s) => s.approveEdition);
  const [cardEdit, setCardEdit] = useState(false);
  const [cardDraft, setCardDraft] = useState({ title: "", caption: "" });
  const [copyEdit, setCopyEdit] = useState(false);
  const [copyDraft, setCopyDraft] = useState({ title: "", body: "", tags: "" });
  const [historyOpen, setHistoryOpen] = useState(false);
  const cards = doc.xhs.cards;
  const index = Math.min(cardIndex, Math.max(0, cards.length - 1));
  const card = cards[index];
  const images = useMemo(() => cardImages(cards), [cards]);
  const locked = busy !== "";
  if (!card) return <p className="bl-empty">当前版本没有卡片。</p>;

  const move = async (delta: number) => {
    const next = await reorderCard("xhs", card.id, delta);
    if (next) setCardIndex(Math.min(next.xhs.cards.length - 1, Math.max(0, index + delta)));
  };
  const saveCard = async () => {
    const next = await editEdition("xhs", { source: "manual", cardId: card.id, title: cardDraft.title, caption: cardDraft.caption });
    if (next) setCardEdit(false);
  };
  const saveCopy = async () => {
    const tags = copyDraft.tags.split(/[,，、]/).map(tag => tag.trim()).filter(Boolean);
    const next = await editEdition("xhs", { source: "manual", deckTitle: copyDraft.title, body: copyDraft.body, tags });
    if (next) setCopyEdit(false);
  };

  return (
    <div className="bl-panel bl-xhs">
      <div className="bl-stage">
        <div className="bl-art">
          <button type="button" aria-label="上一张" disabled={locked} onClick={() => setCardIndex((index + cards.length - 1) % cards.length)}>
            <ChevronLeft aria-hidden="true" size={16} />
          </button>
          {images[index]
            ? <img alt={"小红书第" + (index + 1) + "张"} src={images[index]} />
            : <div className="bl-empty">画面暂不可渲染</div>}
          <button type="button" aria-label="下一张" disabled={locked} onClick={() => setCardIndex((index + 1) % cards.length)}>
            <ChevronRight aria-hidden="true" size={16} />
          </button>
        </div>
        <div className="bl-thumbs">
          {cards.map((item, position) => (
            <button
              key={item.id}
              type="button"
              aria-label={"查看第" + (position + 1) + "张"}
              aria-pressed={position === index}
              disabled={locked}
              onClick={() => setCardIndex(position)}
            >
              {images[position] && <img src={images[position]} alt="" />}
            </button>
          ))}
        </div>
      </div>
      <div className="bl-side">
        <small>第 {index + 1} / {cards.length} 张 · 小红书 v{doc.xhs.revision} · {doc.xhs.approval === "approved" ? "已核对" : "待核对"}</small>
        <h2>{doc.xhs.title}</h2>
        <p className="bl-caption">{card.caption}</p>
        <p className="bl-tags">{doc.xhs.tags.map(tag => "#" + tag).join(" ")}</p>
        <div className="bl-controls">
          <button type="button" aria-label="卡片前移" disabled={locked || index <= 0} onClick={() => void move(-1)}>
            <ArrowLeft aria-hidden="true" size={14} />前移
          </button>
          <button type="button" aria-label="卡片后移" disabled={locked || index >= cards.length - 1} onClick={() => void move(1)}>
            后移<ArrowRight aria-hidden="true" size={14} />
          </button>
          <button
            type="button"
            aria-pressed={Boolean(card.locked)}
            disabled={locked}
            onClick={() => void setCardLock("xhs", card.id, !card.locked)}
          >
            {card.locked ? <Lock aria-hidden="true" size={14} /> : <LockOpen aria-hidden="true" size={14} />}
            {card.locked ? "已锁定" : "锁定标题"}
          </button>
          <button
            type="button"
            disabled={locked}
            onClick={() => {
              setCardDraft({ title: card.title, caption: card.caption });
              setCardEdit(!cardEdit);
            }}
          >
            <PencilLine aria-hidden="true" size={14} />{cardEdit ? "收起编辑" : "编辑此卡"}
          </button>
          <button
            type="button"
            disabled={locked}
            onClick={() => {
              setCopyDraft({ title: doc.xhs.title, body: doc.xhs.body, tags: doc.xhs.tags.join("、") });
              setCopyEdit(!copyEdit);
            }}
          >
            编辑文案
          </button>
          <button type="button" disabled={locked} onClick={() => setHistoryOpen(!historyOpen)}>
            <History aria-hidden="true" size={14} />版本记录
          </button>
        </div>
        {cardEdit && (
          <div className="bl-form">
            <strong>手动编辑第 {index + 1} 张卡片</strong>
            <input
              aria-label="卡片标题"
              maxLength={11}
              value={cardDraft.title}
              disabled={locked}
              onChange={(event) => setCardDraft({ ...cardDraft, title: event.target.value })}
            />
            <input
              aria-label="卡片配文"
              maxLength={23}
              value={cardDraft.caption}
              disabled={locked}
              onChange={(event) => setCardDraft({ ...cardDraft, caption: event.target.value })}
            />
            <div className="bl-controls">
              <button type="button" disabled={locked} onClick={() => void saveCard()}>保存卡片</button>
              <button type="button" disabled={locked} onClick={() => setCardEdit(false)}>取消</button>
            </div>
          </div>
        )}
        {copyEdit && (
          <div className="bl-form">
            <strong>编辑小红书发布文案</strong>
            <input
              aria-label="发布标题"
              maxLength={40}
              value={copyDraft.title}
              disabled={locked}
              onChange={(event) => setCopyDraft({ ...copyDraft, title: event.target.value })}
            />
            <textarea
              aria-label="正文"
              rows={4}
              value={copyDraft.body}
              disabled={locked}
              onChange={(event) => setCopyDraft({ ...copyDraft, body: event.target.value })}
            />
            <input
              aria-label="话题"
              value={copyDraft.tags}
              disabled={locked}
              onChange={(event) => setCopyDraft({ ...copyDraft, tags: event.target.value })}
            />
            <div className="bl-controls">
              <button type="button" disabled={locked} onClick={() => void saveCopy()}>保存文案</button>
              <button type="button" disabled={locked} onClick={() => setCopyEdit(false)}>取消</button>
            </div>
          </div>
        )}
        {historyOpen && (
          <EditionHistory edition="xhs" doc={doc} busy={busy} onRestore={(revision) => void restoreVersion("xhs", revision)} />
        )}
      </div>
      <div className="bl-actions">
        <small>{doc.xhs.approval === "approved" ? "已核对该平台当前版本" : "核对后可进行本地交接"}</small>
        <button type="button" className="bl-primary" disabled={locked || doc.xhs.approval === "approved"} onClick={() => void approveEdition("xhs", doc.xhs.revision)}>
          <Check aria-hidden="true" size={14} />{doc.xhs.approval === "approved" ? "已核对 v" + doc.xhs.revision : "核对此版"}
        </button>
      </div>
    </div>
  );
}

function XPanel({ doc, busy }: { doc: BilingualDocument; busy: string }) {
  const editEdition = useBilingualStore((s) => s.editEdition);
  const approveEdition = useBilingualStore((s) => s.approveEdition);
  const restoreVersion = useBilingualStore((s) => s.restoreVersion);
  const [editOpen, setEditOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [draft, setDraft] = useState({ text: "", posts: "", includeCards: false });
  const locked = busy !== "";
  const save = async () => {
    const posts = draft.posts.split(/\n{2,}/).map(post => post.trim()).filter(Boolean);
    const postsChanged = draft.posts.trim() !== doc.x.posts.join("\n\n").trim();
    const next = await editEdition("x", {
      source: "manual",
      text: draft.text,
      ...(postsChanged ? { posts: posts.length ? posts : [draft.text] } : {}),
      includeCards: draft.includeCards,
    });
    if (next) setEditOpen(false);
  };
  return (
    <div className="bl-panel bl-x">
      <div className="bl-x-main">
        <small>
          英文 X v{doc.x.revision} · {doc.x.approval === "approved" ? "已核对" : "待核对"} · 纯文字可交付
          {doc.x.includeCards ? " · 已附加可选图卡" : ""}
        </small>
        <XTextPreview x={doc.x} />
        <div className="bl-controls">
          <button
            type="button"
            disabled={locked}
            onClick={() => {
              setDraft({ text: doc.x.text, posts: doc.x.posts.join("\n\n"), includeCards: doc.x.includeCards });
              setEditOpen(!editOpen);
            }}
          >
            <PencilLine aria-hidden="true" size={14} />{editOpen ? "收起编辑" : "编辑 X 文案"}
          </button>
          <button type="button" disabled={locked} onClick={() => setHistoryOpen(!historyOpen)}>
            <History aria-hidden="true" size={14} />版本记录
          </button>
        </div>
        {editOpen && (
          <div className="bl-form">
            <label>
              X 主帖
              <textarea
                aria-label="X 主帖"
                rows={4}
                value={draft.text}
                disabled={locked}
                onChange={(event) => setDraft({ ...draft, text: event.target.value })}
              />
            </label>
            <label>
              X 串帖（空行分段）
              <textarea
                aria-label="X 串帖"
                rows={5}
                value={draft.posts}
                disabled={locked}
                onChange={(event) => setDraft({ ...draft, posts: event.target.value })}
              />
            </label>
            <label className="bl-check">
              <input
                type="checkbox"
                aria-label="附加图卡（可选）"
                checked={draft.includeCards}
                disabled={locked}
                onChange={(event) => setDraft({ ...draft, includeCards: event.target.checked })}
              />
              附加图卡（可选）
            </label>
            <div className="bl-controls">
              <button type="button" disabled={locked} onClick={() => void save()}>保存 X 文案</button>
              <button type="button" disabled={locked} onClick={() => setEditOpen(false)}>取消</button>
            </div>
          </div>
        )}
        {historyOpen && (
          <EditionHistory edition="x" doc={doc} busy={busy} onRestore={(revision) => void restoreVersion("x", revision)} />
        )}
      </div>
      <div className="bl-actions">
        <small>纯文字校样可直接交付；改动后请重新核对。</small>
        <button type="button" className="bl-primary" disabled={locked || doc.x.approval === "approved"} onClick={() => void approveEdition("x", doc.x.revision)}>
          <Check aria-hidden="true" size={14} />{doc.x.approval === "approved" ? "已核对 v" + doc.x.revision : "核对此版"}
        </button>
      </div>
    </div>
  );
}

function VideoPanel({ doc, busy }: { doc: BilingualDocument; busy: string }) {
  const video = useBilingualStore((s) => s.video);
  const renderVideo = useBilingualStore((s) => s.renderVideo);
  return (
    <div className="bl-panel bl-video">
      <div className="bl-video-copy">
        <h2>代码短片 · 3:4</h2>
        <p>从当前小红书四张卡片的同一版本生成；修改卡片后需重新生成，不会改动卡片原稿。</p>
        <small>当前视频 {video ? "对应 v" + video.revision : "尚未生成"} · 卡片版本 v{doc.xhs.revision} · 本地 MP4，无上传。</small>
      </div>
      <VideoStage
        clip={video ? { url: video.url, seconds: video.seconds, revision: video.revision } : null}
        deckRevision={doc.xhs.revision}
        busy={busy}
        onRender={() => void renderVideo()}
      />
    </div>
  );
}

export function BilingualWorkspace() {
  const doc = useBilingualStore((s) => s.doc);
  const tab = useBilingualStore((s) => s.tab);
  const busy = useBilingualStore((s) => s.busy);
  const note = useBilingualStore((s) => s.note);
  const error = useBilingualStore((s) => s.error);
  const setTab = useBilingualStore((s) => s.setTab);
  const close = useBilingualStore((s) => s.close);
  if (!doc) return null;
  return (
    <section className="bilingual-workspace" aria-label="双语作品工作台">
      <header className="bl-header">
        <button type="button" className="bl-back" aria-label="返回作品" onClick={close}>
          <ArrowLeft aria-hidden="true" size={15} />返回
        </button>
        <strong>{doc.xhs.title || doc.goal}</strong>
        <small>
          小红书 v{doc.xhs.revision} · {doc.xhs.approval === "approved" ? "已核对" : "待核对"}
          {" / "}X v{doc.x.revision} · {doc.x.approval === "approved" ? "已核对" : "待核对"}
        </small>
      </header>
      <nav className="bl-tabs" aria-label="双语视图">
        {TABS.map(item => (
          <button
            key={item.id}
            type="button"
            aria-pressed={tab === item.id}
            disabled={Boolean(busy)}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>
      <p className="bl-status" role="status">{busy || error || note || "本地保存 · 未连接任何平台"}</p>
      <div className="bl-body">
        {tab === "xhs" && <XhsPanel doc={doc} busy={busy} />}
        {tab === "x" && <XPanel doc={doc} busy={busy} />}
        {tab === "video" && <VideoPanel doc={doc} busy={busy} />}
        {tab === "delivery" && <BilingualDelivery doc={doc} />}
      </div>
    </section>
  );
}
