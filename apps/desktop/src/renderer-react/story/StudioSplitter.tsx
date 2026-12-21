import { useRef } from "react";
import { CONVERSATION_MAX_WIDTH, CONVERSATION_MIN_WIDTH } from "./studio-store.ts";

interface StudioSplitterProps {
  width: number;
  onChange(width: number): void;
}

export function StudioSplitter({ width, onChange }: StudioSplitterProps) {
  const dragging = useRef(false);
  const root = useRef<HTMLDivElement>(null);

  function fromPointer(clientX: number) {
    const layout = root.current?.parentElement;
    if (!layout) return;
    const rect = layout.getBoundingClientRect();
    if (rect.width <= 0) return;
    onChange(Math.round(((clientX - rect.left) / rect.width) * 100));
  }

  return (
    <div
      ref={root}
      className="md-splitter"
      role="separator"
      aria-orientation="vertical"
      aria-label="调整对话区宽度"
      aria-valuemin={CONVERSATION_MIN_WIDTH}
      aria-valuemax={CONVERSATION_MAX_WIDTH}
      aria-valuenow={width}
      data-min="24"
      data-max="48"
      tabIndex={0}
      onPointerDown={(event) => {
        dragging.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        fromPointer(event.clientX);
      }}
      onPointerMove={(event) => {
        if (dragging.current) fromPointer(event.clientX);
      }}
      onPointerUp={(event) => {
        dragging.current = false;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      }}
      onPointerCancel={() => {
        dragging.current = false;
      }}
      onDoubleClick={() => onChange(32)}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          onChange(width - 2);
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          onChange(width + 2);
        } else if (event.key === "Home") {
          event.preventDefault();
          onChange(CONVERSATION_MIN_WIDTH);
        } else if (event.key === "End") {
          event.preventDefault();
          onChange(CONVERSATION_MAX_WIDTH);
        }
      }}
    />
  );
}
