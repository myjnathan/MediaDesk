import { useRef, type DragEvent } from "react";
import { THREAD_LIMIT_BOUNDS } from "../../../shared/ipc-studio-types.ts";
import { useThreadStore } from "../../stores/thread-store.ts";
import { StatusLine } from "../StatusLine.tsx";

export function ThreadComposerPanel() {
  const open = useThreadStore((state) => state.open);
  const plan = useThreadStore((state) => state.plan);
  const limit = useThreadStore((state) => state.limit);
  const numbering = useThreadStore((state) => state.numbering);
  const loading = useThreadStore((state) => state.loading);
  const setLimit = useThreadStore((state) => state.setLimit);
  const setNumbering = useThreadStore((state) => state.setNumbering);
  const editBody = useThreadStore((state) => state.editBody);
  const move = useThreadStore((state) => state.move);
  const merge = useThreadStore((state) => state.merge);
  const splitPost = useThreadStore((state) => state.splitPost);
  const copyThread = useThreadStore((state) => state.copyThread);
  const close = useThreadStore((state) => state.close);
  const textareaRefs = useRef<Array<HTMLTextAreaElement | null>>([]);

  if (!open) return null;
  const posts = plan ? plan.posts : [];

  const onDragStart = (event: DragEvent<HTMLElement>, index: number): void => {
    event.dataTransfer.setData("text/plain", String(index));
    event.dataTransfer.effectAllowed = "move";
  };
  const onDragOver = (event: DragEvent<HTMLLIElement>): void => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  };
  const onDrop = (event: DragEvent<HTMLLIElement>, index: number): void => {
    event.preventDefault();
    const from = Number(event.dataTransfer.getData("text/plain"));
    if (Number.isInteger(from)) move(from, index);
  };

  return (
    <section className="thread-composer-panel" id="thread-composer-panel">
      <div className="section-head">
        <div>
          <h3>串推编辑器</h3>
          <p className="section-hint" id="thread-hint">
            {plan ? `${plan.postCount} 条 · 每条上限 ${limit}` : "正在拆分…"}
          </p>
        </div>
        <div className="button-row">
          <button
            id="btn-thread-copy"
            type="button"
            className="btn small primary"
            disabled={posts.length === 0}
            onClick={() => void copyThread()}
          >
            复制整条串推
          </button>
          <button id="btn-thread-close" type="button" className="btn small ghost" onClick={close}>
            关闭
          </button>
        </div>
      </div>

      <div className="thread-controls">
        <label className="thread-field" htmlFor="thread-limit">
          <span className="thread-control-label">每条上限</span>
          <input
            id="thread-limit"
            type="number"
            className="text-input"
            min={THREAD_LIMIT_BOUNDS.min}
            max={THREAD_LIMIT_BOUNDS.max}
            value={limit}
            onChange={(event) => setLimit(Number(event.target.value))}
          />
        </label>
        <label className="thread-check" htmlFor="thread-numbering">
          <input
            id="thread-numbering"
            type="checkbox"
            checked={numbering}
            onChange={(event) => setNumbering(event.target.checked)}
          />
          <span>编号 n/m</span>
        </label>
        {loading ? <span className="thread-loading">正在拆分…</span> : null}
      </div>

      <ol className="thread-post-list" id="thread-post-list">
        {posts.map((post, index) => {
          const last = index === posts.length - 1;
          return (
            <li
              key={index}
              className={`thread-post-card${post.overflow ? " thread-post-card--overflow" : ""}`}
              data-index={index}
              data-position={post.position}
              data-remaining={post.remaining}
              data-text={post.text}
              data-overflow={String(post.overflow)}
              onDragOver={onDragOver}
              onDrop={(event) => onDrop(event, index)}
            >
              <header className="thread-post-head">
                <span
                  className="thread-post-position"
                  draggable
                  title="拖动排序"
                  onDragStart={(event) => onDragStart(event, index)}
                >
                  第 {post.position} 条
                </span>
                <span className="thread-post-remaining" data-remaining={post.remaining}>
                  剩余 {post.remaining}
                </span>
              </header>
              <textarea
                id={`thread-post-body-${index}`}
                ref={(node) => {
                  textareaRefs.current[index] = node;
                }}
                className="text-area thread-post-body"
                value={post.body}
                onChange={(event) => editBody(index, event.target.value)}
              />
              <div className="thread-post-actions">
                <button
                  id={`thread-post-up-${index}`}
                  type="button"
                  className="btn small"
                  disabled={index === 0}
                  onClick={() => move(index, index - 1)}
                >
                  上移
                </button>
                <button
                  id={`thread-post-down-${index}`}
                  type="button"
                  className="btn small"
                  disabled={last}
                  onClick={() => move(index, index + 1)}
                >
                  下移
                </button>
                <button
                  id={`thread-post-merge-${index}`}
                  type="button"
                  className="btn small"
                  disabled={last}
                  onClick={() => merge(index)}
                >
                  合并下一条
                </button>
                <button
                  id={`thread-post-split-${index}`}
                  type="button"
                  className="btn small"
                  onClick={() => splitPost(index, textareaRefs.current[index]?.selectionStart ?? 0)}
                >
                  在此拆分
                </button>
              </div>
            </li>
          );
        })}
      </ol>
      <StatusLine id="thread-status" />
    </section>
  );
}
