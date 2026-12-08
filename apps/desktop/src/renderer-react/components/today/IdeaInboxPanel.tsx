import { useEffect, useMemo, useState } from "react";
import type { DraftTargetPlatform } from "../../../shared/ipc-contract.ts";
import type { Idea, IdeaStatus } from "../../../shared/ipc-ideas-types.ts";
import { useIdeasStore } from "../../stores/ideas-store.ts";
import { platformLabel } from "../../domain/labels.ts";
import { StatusLine } from "../StatusLine.tsx";

const PLATFORM_OPTIONS: DraftTargetPlatform[] = [
  "wechat-mp",
  "xiaohongshu",
  "douyin",
  "wechat-channels",
  "sspai",
  "woshipm",
  "uisdc",
  "x",
];

const COLUMNS: { status: IdeaStatus; label: string }[] = [
  { status: "inbox", label: "灵感" },
  { status: "draft", label: "草稿" },
  { status: "scheduled", label: "已排期" },
];

function parseTags(value: string): string[] {
  return value
    .split(/[,，]/u)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function matchesFilters(idea: Idea, tagFilter: string, search: string): boolean {
  if (tagFilter) {
    const key = tagFilter.toLowerCase();
    if (!idea.tags.some((tag) => tag.toLowerCase() === key)) return false;
  }
  const query = search.trim().toLowerCase();
  if (query && !`${idea.title}\n${idea.note}`.toLowerCase().includes(query)) return false;
  return true;
}

function collectTags(ideas: readonly Idea[]): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const idea of ideas) {
    for (const tag of idea.tags) {
      const key = tag.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      tags.push(tag);
    }
  }
  return tags;
}

export function IdeaInboxPanel() {
  const ideas = useIdeasStore((state) => state.ideas);
  const loading = useIdeasStore((state) => state.loading);
  const tagFilter = useIdeasStore((state) => state.tagFilter);
  const search = useIdeasStore((state) => state.search);
  const platform = useIdeasStore((state) => state.platform);
  const load = useIdeasStore((state) => state.load);
  const setTagFilter = useIdeasStore((state) => state.setTagFilter);
  const setSearch = useIdeasStore((state) => state.setSearch);
  const setPlatform = useIdeasStore((state) => state.setPlatform);
  const create = useIdeasStore((state) => state.create);
  const convert = useIdeasStore((state) => state.convert);
  const schedule = useIdeasStore((state) => state.schedule);
  const remove = useIdeasStore((state) => state.remove);

  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [tagText, setTagText] = useState("");

  useEffect(() => {
    void load();
  }, [load]);

  const tagOptions = useMemo(() => collectTags(ideas), [ideas]);
  const visible = useMemo(
    () => ideas.filter((idea) => matchesFilters(idea, tagFilter, search)),
    [ideas, tagFilter, search],
  );

  const submit = async (): Promise<void> => {
    const ok = await create({ title, note, tags: parseTags(tagText) });
    if (!ok) return;
    setTitle("");
    setNote("");
    setTagText("");
  };

  return (
    <section className="pane-section" id="idea-inbox">
      <div className="section-head">
        <div>
          <h3>灵感收件箱</h3>
          <p className="section-hint">随手记下灵感，再转为草稿或排期；全程本地，不自动推送。</p>
        </div>
        <button id="btn-idea-refresh" type="button" className="btn ghost" onClick={() => void load()}>
          刷新
        </button>
      </div>

      <div className="idea-capture">
        <input
          id="idea-title"
          className="text-input"
          type="text"
          maxLength={200}
          placeholder="记录一句灵感…"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") void submit();
          }}
        />
        <textarea
          id="idea-note"
          className="text-area idea-note-input"
          maxLength={4000}
          placeholder="补充想法、选题角度、素材链接（可选）"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <input
          id="idea-tags"
          className="text-input"
          type="text"
          placeholder="标签，用逗号分隔（可选）"
          value={tagText}
          onChange={(event) => setTagText(event.target.value)}
        />
        <button id="btn-idea-create" type="button" className="btn small primary" onClick={() => void submit()}>
          收进灵感
        </button>
      </div>

      <div className="idea-controls">
        <input
          id="idea-search"
          className="text-input"
          type="search"
          placeholder="搜索标题或备注"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select
          id="idea-tag-filter"
          className="select"
          value={tagFilter}
          onChange={(event) => setTagFilter(event.target.value)}
        >
          <option value="">全部标签</option>
          {tagOptions.map((tag) => (
            <option key={tag.toLowerCase()} value={tag}>
              {tag}
            </option>
          ))}
        </select>
        <label htmlFor="idea-schedule-platform" className="idea-platform-label">
          排期平台
        </label>
        <select
          id="idea-schedule-platform"
          className="select"
          value={platform}
          onChange={(event) => setPlatform(event.target.value as DraftTargetPlatform)}
        >
          {PLATFORM_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {platformLabel(option)}
            </option>
          ))}
        </select>
      </div>

      <div className="idea-board">
        {COLUMNS.map((column) => {
          const cards = visible.filter((idea) => idea.status === column.status);
          return (
            <section key={column.status} className="idea-column" id={`idea-column-${column.status}`}>
              <header className="idea-column-head">
                <span className="idea-column-title">{column.label}</span>
                <span className="idea-column-count badge">{`${cards.length}`}</span>
              </header>
              <ul className="idea-card-list">
                {cards.length === 0 ? (
                  <li className="empty-line">
                    {loading ? "正在加载…" : column.status === "inbox" ? "收件箱是空的。" : "暂无"}
                  </li>
                ) : (
                  cards.map((idea) => (
                    <li
                      key={idea.id}
                      className="idea-card"
                      data-idea-id={idea.id}
                      data-status={idea.status}
                      data-idea-title={idea.title}
                    >
                      <p className="idea-card-title">{idea.title}</p>
                      {idea.note ? <p className="idea-card-note">{idea.note}</p> : null}
                      {idea.tags.length > 0 ? (
                        <div className="idea-tag-row">
                          {idea.tags.map((tag) => (
                            <span key={tag.toLowerCase()} className="idea-tag">
                              {tag}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      <div className="idea-card-actions">
                        {idea.status === "inbox" ? (
                          <button
                            type="button"
                            className="btn small primary"
                            data-action="idea-convert"
                            onClick={() => void convert(idea.id)}
                          >
                            转为草稿
                          </button>
                        ) : null}
                        {idea.status === "draft" ? (
                          <button
                            type="button"
                            className="btn small primary"
                            data-action="idea-schedule"
                            onClick={() => void schedule(idea.id)}
                          >
                            排期
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="btn small ghost"
                          data-action="idea-delete"
                          onClick={() => void remove(idea.id)}
                        >
                          删除
                        </button>
                      </div>
                    </li>
                  ))
                )}
              </ul>
            </section>
          );
        })}
      </div>

      <StatusLine id="idea-inbox-status" />
    </section>
  );
}
