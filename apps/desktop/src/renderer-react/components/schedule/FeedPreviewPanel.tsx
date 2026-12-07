import { useEffect, useRef, useState } from "react";
import { GripVertical, ImagePlus } from "lucide-react";
import type {
  DraftTargetPlatform,
  MediaAssetView,
  MediaListResponse,
} from "../../../shared/ipc-contract.ts";
import type { FeedTileView } from "../../../shared/ipc-schedule-types.ts";
import { call, errorText } from "../../ipc.ts";
import { FEED_PLATFORM_OPTIONS, useFeedPlanStore } from "../../stores/feed-plan-store.ts";
import { useWorkspaceStore } from "../../stores/workspace-store.ts";
import { formatScheduleTime, scheduleStatusLabel, scheduleStatusTone } from "../../domain/schedule.ts";
import { platformLabel } from "../../domain/labels.ts";
import { StatusLine } from "../StatusLine.tsx";

function TileCover({ tile }: { tile: FeedTileView }) {
  const assetId = tile.cover.kind === "asset" ? tile.cover.assetId : "";
  return (
    <div className="feed-tile-cover-frame">
      {tile.coverUrl ? (
        <img
          className="feed-tile-cover"
          src={tile.coverUrl}
          data-asset-id={assetId}
          alt={tile.title}
          loading="lazy"
        />
      ) : (
        <div className="feed-tile-title-card" data-asset-id={assetId}>
          <span>{tile.title}</span>
        </div>
      )}
    </div>
  );
}

export function FeedPreviewPanel() {
  const platform = useFeedPlanStore((state) => state.platform);
  const plan = useFeedPlanStore((state) => state.plan);
  const coverPickerFor = useFeedPlanStore((state) => state.coverPickerFor);
  const setPlatform = useFeedPlanStore((state) => state.setPlatform);
  const load = useFeedPlanStore((state) => state.load);
  const reorder = useFeedPlanStore((state) => state.reorder);
  const setCover = useFeedPlanStore((state) => state.setCover);
  const toggleCoverPicker = useFeedPlanStore((state) => state.toggleCoverPicker);
  const setStatus = useWorkspaceStore((state) => state.setStatus);
  const dragIdRef = useRef<string | null>(null);
  const [assets, setAssets] = useState<MediaAssetView[]>([]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (coverPickerFor === null) return;
    void (async () => {
      try {
        const data = await call<MediaListResponse>("media:list");
        setAssets(Array.isArray(data.assets) ? data.assets : []);
      } catch (error) {
        setStatus("feed-status-line", errorText(error), "error");
      }
    })();
  }, [coverPickerFor, setStatus]);

  const scheduledIds =
    plan?.tiles.filter((tile) => tile.status === "scheduled").map((tile) => tile.scheduleId) ?? [];

  const handleDrop = (targetId: string) => {
    const sourceId = dragIdRef.current;
    dragIdRef.current = null;
    if (sourceId === null || sourceId === targetId) return;
    const order = scheduledIds.slice();
    const from = order.indexOf(sourceId);
    const to = order.indexOf(targetId);
    if (from < 0 || to < 0) return;
    order.splice(from, 1);
    order.splice(to, 0, sourceId);
    void reorder(order);
  };

  return (
    <section id="schedule-feed-preview" className="schedule-feed-preview">
      <div className="section-head">
        <h4>主页预览</h4>
        <span className="muted">像关注者一样预览即将发布的内容</span>
      </div>

      <div className="feed-controls">
        <label htmlFor="feed-platform">平台</label>
        <select
          id="feed-platform"
          className="select"
          value={platform}
          onChange={(event) => setPlatform(event.target.value as DraftTargetPlatform)}
        >
          {FEED_PLATFORM_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {platformLabel(option)}
            </option>
          ))}
        </select>
        <span className="muted">
          {plan ? `${plan.layout.columns} 列 · ${plan.layout.aspectRatio}` : ""}
        </span>
      </div>

      {plan === null ? (
        <p className="muted">正在加载预览…</p>
      ) : plan.tiles.length === 0 ? (
        <p id="feed-empty" className="muted">暂无该平台的即将发布排期。</p>
      ) : (
        <div
          id="feed-grid"
          className={plan.layout.mode === "list" ? "feed-grid feed-grid-list" : "feed-grid"}
          data-feed-mode={plan.layout.mode}
          data-feed-columns={plan.layout.columns}
          data-feed-aspect={plan.layout.aspectRatio}
        >
          {plan.tiles.map((tile) => {
            const draggable = tile.status === "scheduled";
            return (
              <article
                key={tile.scheduleId}
                className="feed-tile"
                data-schedule-id={tile.scheduleId}
                data-status={tile.status}
                draggable={draggable}
                onDragStart={() => {
                  dragIdRef.current = tile.scheduleId;
                }}
                onDragEnd={() => {
                  dragIdRef.current = null;
                }}
                onDragOver={(event) => {
                  if (draggable) event.preventDefault();
                }}
                onDrop={(event) => {
                  if (!draggable) return;
                  event.preventDefault();
                  handleDrop(tile.scheduleId);
                }}
              >
                <div className="feed-tile-cover-wrap">
                  <TileCover tile={tile} />
                  {draggable ? (
                    <span className="feed-drag-handle" aria-hidden="true">
                      <GripVertical size={14} strokeWidth={2} />
                    </span>
                  ) : null}
                  <button
                    type="button"
                    className="btn small feed-cover-button"
                    data-action="feed-cover"
                    data-schedule-id={tile.scheduleId}
                    onClick={() => toggleCoverPicker(tile.scheduleId)}
                  >
                    <ImagePlus size={13} strokeWidth={2} />
                    换封面
                  </button>
                </div>
                <div className="feed-tile-meta">
                  <span className="feed-tile-title">{tile.title}</span>
                  <span className="feed-tile-time">{formatScheduleTime(tile.plannedAt)}</span>
                  <span className={`feed-tile-status ${scheduleStatusTone(tile.status)}`}>
                    {scheduleStatusLabel(tile.status)}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {coverPickerFor !== null ? (
        <div id="feed-cover-picker" className="feed-cover-picker">
          <div className="section-head">
            <h4>选择素材库封面</h4>
            <button
              id="btn-feed-cover-reset"
              type="button"
              className="btn small"
              onClick={async () => {
                if (await setCover(coverPickerFor, null)) toggleCoverPicker(null);
              }}
            >
              恢复默认
            </button>
          </div>
          {assets.length === 0 ? (
            <p className="muted">素材库为空，请先在工坊导入图片。</p>
          ) : (
            <div className="feed-cover-options">
              {assets.map((asset) => (
                <button
                  key={asset.id}
                  type="button"
                  className="feed-cover-option"
                  data-asset-id={asset.id}
                  onClick={async () => {
                    if (await setCover(coverPickerFor, asset.id)) toggleCoverPicker(null);
                  }}
                >
                  <img src={asset.fileUrl} alt={asset.alt || asset.fileName} loading="lazy" />
                  <span>{asset.fileName}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}

      <StatusLine id="feed-status-line" />
    </section>
  );
}
