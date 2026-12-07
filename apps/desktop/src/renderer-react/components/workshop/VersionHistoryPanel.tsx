import {
  HISTORY_SOURCE_LABELS,
  type StudioHistoryVersionView,
} from "../../../shared/ipc-studio-types.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { StatusLine } from "../StatusLine.tsx";

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDelta(delta: number): string {
  if (delta > 0) return `+${delta} 字`;
  if (delta < 0) return `${delta} 字`;
  return "±0 字";
}

function deltaOf(versions: StudioHistoryVersionView[], index: number): number {
  const older = versions[index + 1];
  return older ? versions[index]!.wordCount - older.wordCount : 0;
}

export function VersionHistoryPanel() {
  const open = useWorkshopStore((state) => state.historyOpen);
  const versions = useWorkshopStore((state) => state.historyVersions);
  const selectedId = useWorkshopStore((state) => state.historySelectedId);
  const preview = useWorkshopStore((state) => state.historyPreview);
  const loading = useWorkshopStore((state) => state.historyLoading);
  const selectHistoryVersion = useWorkshopStore((state) => state.selectHistoryVersion);
  const restoreHistoryVersion = useWorkshopStore((state) => state.restoreHistoryVersion);
  if (!open) return null;

  const removed = preview ? preview.hunks.reduce((sum, hunk) => sum + hunk.oldLines.length, 0) : 0;
  const added = preview ? preview.hunks.reduce((sum, hunk) => sum + hunk.newLines.length, 0) : 0;

  return (
    <section
      className="version-history-panel"
      id="version-history-panel"
      data-loading={loading ? "true" : "false"}
    >
      <div className="version-history-head">
        <h4>版本历史</h4>
        <span className="count">{versions.length} 个版本</span>
      </div>
      {versions.length > 0 ? (
        <ul className="version-history-list" id="version-history-list">
          {versions.map((version, index) => {
            const delta = deltaOf(versions, index);
            return (
              <li key={version.id}>
                <button
                  type="button"
                  className={`version-row${selectedId === version.id ? " is-selected" : ""}`}
                  data-snapshot-id={version.id}
                  data-source={version.source}
                  data-word-count={version.wordCount}
                  data-word-delta={delta}
                  aria-pressed={selectedId === version.id}
                  onClick={() => void selectHistoryVersion(version.id)}
                >
                  <span className={`version-badge version-badge--${version.source}`}>
                    {HISTORY_SOURCE_LABELS[version.source]}
                  </span>
                  <span className="version-time">{formatTime(version.createdAt)}</span>
                  <span className="version-delta" data-tone={delta >= 0 ? "up" : "down"}>
                    {formatDelta(delta)}
                  </span>
                  <span className="version-words">{version.wordCount} 字</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="version-empty">保存草稿后会自动记录版本。</p>
      )}
      {preview ? (
        <div className="version-diff" id="version-history-diff" data-kind={preview.source}>
          <div className="version-diff-head">
            <span className="version-diff-title">{preview.snapshotTitle || "未命名版本"}</span>
            <span className="version-diff-stats">
              <span className="version-diff-added">+{added}</span>
              <span className="version-diff-removed">-{removed}</span>
              <span className="version-diff-words">
                {preview.snapshotWordCount} → {preview.currentWordCount} 字
              </span>
            </span>
          </div>
          {preview.hunks.length > 0 ? (
            <ul className="version-diff-hunks">
              {preview.hunks.map((hunk) => (
                <li
                  key={hunk.id}
                  className={`version-diff-hunk diff-hunk--${hunk.kind}`}
                  data-kind={hunk.kind}
                >
                  {hunk.oldLines.map((line, lineIndex) => (
                    <p key={`old-${lineIndex}`} className="diff-line removed" data-kind="removed">
                      {line}
                    </p>
                  ))}
                  {hunk.newLines.map((line, lineIndex) => (
                    <p key={`new-${lineIndex}`} className="diff-line added" data-kind="added">
                      {line}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          ) : (
            <p className="version-empty">该版本与当前草稿内容一致。</p>
          )}
          <div className="version-diff-actions">
            <button
              id="btn-version-restore"
              type="button"
              className="btn small primary"
              disabled={loading}
              onClick={() => void restoreHistoryVersion()}
            >
              恢复此版本
            </button>
          </div>
        </div>
      ) : versions.length > 0 ? (
        <p className="version-empty">选择一个版本查看与当前草稿的差异。</p>
      ) : null}
      <StatusLine id="history-status" />
    </section>
  );
}
