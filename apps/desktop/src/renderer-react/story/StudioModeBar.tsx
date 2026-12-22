import { ArrowLeft, ArrowRight, Lock, LockOpen, PencilLine } from "lucide-react";
import type { WorkspaceMode } from "./studio-store.ts";

const MODES: ReadonlyArray<{ id: WorkspaceMode; label: string; short: string }> = [
  { id: "A", label: "A 默认创作", short: "创作" },
  { id: "B", label: "B 专注编辑", short: "专注编辑" },
  { id: "C", label: "C 发布前预览", short: "发布前预览" },
];

interface StudioModeBarProps {
  mode: WorkspaceMode;
  page: number;
  pageCount: number;
  locked: boolean;
  disabled: boolean;
  onMode(mode: WorkspaceMode): void;
  onMove(delta: number): void;
  onEdit(): void;
  onToggleLock(): void;
}

export function StudioModeBar({
  mode,
  page,
  pageCount,
  locked,
  disabled,
  onMode,
  onMove,
  onEdit,
  onToggleLock,
}: StudioModeBarProps) {
  return (
    <div className="md-modebar" role="toolbar" aria-label="工作区模式">
      <div className="md-modeswitch" role="group" aria-label="切换模式">
        {MODES.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-label={item.label}
            title={item.label}
            aria-pressed={mode === item.id}
            onClick={() => onMode(item.id)}
          >
            {item.short}
          </button>
        ))}
      </div>
      {mode === "B" && (
        <div className="md-focus-tools" role="group" aria-label="专注编辑">
          <button
            type="button"
            disabled={disabled || page <= 0}
            aria-label="页面前移"
            onClick={() => onMove(-1)}
          >
            <ArrowLeft aria-hidden="true" size={14} strokeWidth={1.8} />
            页面前移
          </button>
          <button
            type="button"
            disabled={disabled || page >= pageCount - 1}
            aria-label="页面后移"
            onClick={() => onMove(1)}
          >
            <ArrowRight aria-hidden="true" size={14} strokeWidth={1.8} />
            页面后移
          </button>
          <button type="button" disabled={disabled} onClick={onEdit}>
            <PencilLine aria-hidden="true" size={14} strokeWidth={1.8} />
            编辑第 {page + 1} 页
          </button>
          <button
            type="button"
            aria-pressed={locked}
            disabled={disabled}
            onClick={onToggleLock}
          >
            {locked ? (
              <Lock aria-hidden="true" size={14} strokeWidth={1.8} />
            ) : (
              <LockOpen aria-hidden="true" size={14} strokeWidth={1.8} />
            )}
            {locked ? "已锁定" : "锁定标题"}
          </button>
        </div>
      )}
    </div>
  );
}
