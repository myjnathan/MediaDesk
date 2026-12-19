import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { DraftTargetPlatform } from "../../../shared/ipc-contract.ts";
import { platformLabel } from "../../domain/labels.ts";
import { useIdeasStore } from "../../stores/ideas-store.ts";
import { StatusLine } from "../StatusLine.tsx";

const PLATFORM_OPTIONS: readonly DraftTargetPlatform[] = [
  "wechat-mp",
  "xiaohongshu",
  "douyin",
  "wechat-channels",
  "sspai",
  "woshipm",
  "uisdc",
  "x",
];

function parseTags(value: string): string[] {
  return value
    .split(/[,，]/u)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

export function IdeaInboxPanel() {
  const ideas = useIdeasStore((state) => state.ideas);
  const load = useIdeasStore((state) => state.load);
  const create = useIdeasStore((state) => state.create);
  const convert = useIdeasStore((state) => state.convert);
  const schedule = useIdeasStore((state) => state.schedule);
  const remove = useIdeasStore((state) => state.remove);
  const platform = useIdeasStore((state) => state.platform);
  const setPlatform = useIdeasStore((state) => state.setPlatform);
  const [title, setTitle] = useState("");
  const [tagText, setTagText] = useState("");

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (): Promise<void> => {
    if (!title.trim()) return;
    const ok = await create({ title, note: "", tags: parseTags(tagText) });
    if (!ok) return;
    setTitle("");
    setTagText("");
  };

  const activeIdeas = ideas.slice(0, 6);

  return (
    <section className="pane-section today-compact-card" id="idea-inbox">
      <div className="section-head">
        <h3>快速灵感</h3>
        <select
          id="idea-platform-select"
          className="select"
          aria-label="排期目标平台"
          value={platform}
          onChange={(event) => setPlatform(event.target.value as DraftTargetPlatform)}
        >
          {PLATFORM_OPTIONS.map((item) => (
            <option key={item} value={item}>
              {platformLabel(item)}
            </option>
          ))}
        </select>
        <span className="badge">{`${ideas.length} 条`}</span>
      </div>

      <div className="idea-quick-bar">
        <input
          id="idea-title"
          className="text-input idea-quick-input"
          type="text"
          maxLength={200}
          placeholder="闪过一句灵感？直接输入并回车…"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") void submit();
          }}
        />
        <input
          id="idea-tags"
          className="text-input idea-quick-tag"
          type="text"
          maxLength={80}
          placeholder="标签"
          value={tagText}
          onChange={(event) => setTagText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") void submit();
          }}
        />
        <button
          id="btn-idea-save"
          type="button"
          className="btn small primary"
          onClick={() => void submit()}
        >
          <Plus aria-hidden="true" size={13} strokeWidth={2} />
          记下
        </button>
      </div>

      {activeIdeas.length === 0 ? (
        <p className="empty-line">还没有灵感记录，写下一句随时可一键转草稿或排期。</p>
      ) : (
        <ul id="idea-list" className="idea-clean-list">
          {activeIdeas.map((idea) => (
            <li key={idea.id} className="idea-clean-row" data-idea-id={idea.id}>
              <div className="idea-clean-text">
                <span className="idea-clean-title">{idea.title}</span>
                {idea.tags.length > 0 ? (
                  <span className="idea-clean-tags">
                    {idea.tags.map((tag) => (
                      <span key={tag} className="idea-tag-pill">
                        {tag}
                      </span>
                    ))}
                  </span>
                ) : null}
              </div>
              <div className="idea-clean-actions">
                <button
                  type="button"
                  className="btn small ghost"
                  data-idea-action="convert"
                  onClick={() => void convert(idea.id)}
                >
                  写草稿
                </button>
                <button
                  type="button"
                  className="btn small ghost"
                  data-idea-action="schedule"
                  onClick={() => void schedule(idea.id)}
                >
                  排期
                </button>
                <button
                  type="button"
                  className="btn small ghost"
                  aria-label="删除灵感"
                  data-idea-action="delete"
                  onClick={() => void remove(idea.id)}
                >
                  <Trash2 aria-hidden="true" size={12} strokeWidth={1.8} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <StatusLine id="idea-inbox-status" />
    </section>
  );
}
