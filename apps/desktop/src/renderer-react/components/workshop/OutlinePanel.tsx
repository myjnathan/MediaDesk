import type { DragEvent } from "react";
import { useOutlineStore } from "../../stores/outline-store.ts";
import { StatusLine } from "../StatusLine.tsx";

interface OutlinePanelProps {
  onSelect(start: number, end: number): void;
}

export function OutlinePanel({ onSelect }: OutlinePanelProps) {
  const open = useOutlineStore((state) => state.open);
  const outline = useOutlineStore((state) => state.outline);
  const loading = useOutlineStore((state) => state.loading);
  const move = useOutlineStore((state) => state.move);

  if (!open) return null;
  const headings = outline ? outline.headings : [];
  const stats = outline ? outline.stats : null;

  const onDragStart = (event: DragEvent<HTMLButtonElement>, index: number): void => {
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
    <section className="outline-panel" id="outline-panel" data-loading={String(loading)}>
      <div className="section-head">
        <div>
          <h3>大纲</h3>
          <p className="section-hint" id="outline-summary">
            {stats ? `${stats.headings} 个标题 · ${stats.words} 字` : "正在解析…"}
          </p>
        </div>
        <span className="outline-hint">点击跳转 · 拖动重排</span>
      </div>
      {headings.length === 0 && !loading ? (
        <p className="section-hint" id="outline-empty">
          未发现标题。用 # 开始一节即可生成大纲。
        </p>
      ) : (
        <ol className="outline-list" id="outline-list">
          {headings.map((heading) => (
            <li
              key={`${heading.index}-${heading.start}`}
              className={`outline-item outline-level-${heading.level}`}
              data-index={heading.index}
              data-level={heading.level}
              data-start={heading.start}
              data-end={heading.end}
              data-words={heading.words}
              data-characters={heading.characters}
              onDragOver={onDragOver}
              onDrop={(event) => onDrop(event, heading.index)}
            >
              <button
                type="button"
                className="outline-jump"
                draggable
                title="点击跳转，拖动重排"
                onDragStart={(event) => onDragStart(event, heading.index)}
                onClick={() => onSelect(heading.start, heading.end)}
              >
                <span className="outline-text">{heading.text || "（无标题）"}</span>
                <span className="outline-count">{heading.words} 字</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      <StatusLine id="outline-status" />
    </section>
  );
}
