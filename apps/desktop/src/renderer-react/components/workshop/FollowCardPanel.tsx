import { useEffect, useMemo } from "react";
import {
  FOLLOW_CARD_PRESETS,
  buildFollowCardLayout,
  countDarkModules,
  type FollowCardPreset,
} from "../../../shared/ipc-studio-types.ts";
import type { StudioTheme } from "../../../shared/ipc-contract.ts";
import { useFollowCardStore } from "../../stores/follow-card-store.ts";
import { useMediaStore } from "../../stores/media-store.ts";
import { StatusLine } from "../StatusLine.tsx";

const THEME_LABELS: Record<StudioTheme, string> = {
  apple: "Apple",
  paper: "纸张",
  ink: "墨色",
};

export function FollowCardPanel() {
  const open = useFollowCardStore((state) => state.open);
  const payload = useFollowCardStore((state) => state.payload);
  const preset = useFollowCardStore((state) => state.preset);
  const theme = useFollowCardStore((state) => state.theme);
  const caption = useFollowCardStore((state) => state.caption);
  const handle = useFollowCardStore((state) => state.handle);
  const tagline = useFollowCardStore((state) => state.tagline);
  const avatarAssetId = useFollowCardStore((state) => state.avatarAssetId);
  const logoAssetId = useFollowCardStore((state) => state.logoAssetId);
  const preview = useFollowCardStore((state) => state.preview);
  const savedAsset = useFollowCardStore((state) => state.savedAsset);
  const saving = useFollowCardStore((state) => state.saving);
  const setPayload = useFollowCardStore((state) => state.setPayload);
  const setPreset = useFollowCardStore((state) => state.setPreset);
  const setTheme = useFollowCardStore((state) => state.setTheme);
  const setCaption = useFollowCardStore((state) => state.setCaption);
  const setHandle = useFollowCardStore((state) => state.setHandle);
  const setTagline = useFollowCardStore((state) => state.setTagline);
  const setAvatarAssetId = useFollowCardStore((state) => state.setAvatarAssetId);
  const setLogoAssetId = useFollowCardStore((state) => state.setLogoAssetId);
  const close = useFollowCardStore((state) => state.close);
  const save = useFollowCardStore((state) => state.save);
  const insert = useFollowCardStore((state) => state.insert);
  const assets = useMediaStore((state) => state.assets);

  useEffect(() => {
    if (open) void useMediaStore.getState().refresh();
  }, [open]);

  const layout = useMemo(
    () => buildFollowCardLayout({ payload, preset, theme, caption, handle, tagline }),
    [payload, preset, theme, caption, handle, tagline],
  );

  if (!open) return null;

  const card = layout.ok ? layout.card : null;
  const spec = FOLLOW_CARD_PRESETS[preset];
  const moduleCount = card ? countDarkModules(card) : 0;
  const view = card ? card.qr.size + card.quietZone * 2 : 29;
  const offset = card ? -card.quietZone : -4;

  const exportPng = (): void => {
    if (!preview?.pngDataUrl) return;
    const anchor = document.createElement("a");
    anchor.href = preview.pngDataUrl;
    anchor.download = `follow-${preview.preset}-${preview.width}x${preview.height}.png`;
    anchor.click();
  };

  return (
    <section className="follow-card-panel" id="follow-card-panel">
      <div className="section-head">
        <div>
          <h3>关注卡片</h3>
          <p className="section-hint">
            本地生成关注二维码卡片，扫码内容只保存在本机，不会联网或发布。
          </p>
        </div>
        <div className="button-row">
          <button
            id="btn-follow-card-save"
            type="button"
            className="btn small primary"
            disabled={!card || saving}
            onClick={() => void save()}
          >
            保存到素材库
          </button>
          <button
            id="btn-follow-card-insert"
            type="button"
            className="btn small"
            disabled={!savedAsset}
            onClick={insert}
          >
            插入草稿
          </button>
          <button
            id="btn-follow-card-export"
            type="button"
            className="btn small"
            disabled={!preview?.pngDataUrl}
            onClick={exportPng}
          >
            导出 PNG
          </button>
          <button
            id="btn-follow-card-close"
            type="button"
            className="btn small ghost"
            onClick={close}
          >
            关闭
          </button>
        </div>
      </div>

      <div className="follow-card-controls">
        <label className="quote-card-field" htmlFor="follow-card-payload">
          <span className="quote-card-control-label">二维码内容</span>
          <input
            id="follow-card-payload"
            className="text-input"
            placeholder="链接或短文本，本地编码"
            value={payload}
            onChange={(event) => setPayload(event.target.value)}
          />
        </label>
        <label className="quote-card-field" htmlFor="follow-card-caption">
          <span className="quote-card-control-label">主文案</span>
          <input
            id="follow-card-caption"
            className="text-input"
            placeholder="例如：关注我，一起写作"
            value={caption}
            onChange={(event) => setCaption(event.target.value)}
          />
        </label>
        <label className="quote-card-field" htmlFor="follow-card-handle">
          <span className="quote-card-control-label">账号</span>
          <input
            id="follow-card-handle"
            className="text-input"
            placeholder="@你的账号（可选）"
            value={handle}
            onChange={(event) => setHandle(event.target.value)}
          />
        </label>
        <label className="quote-card-field" htmlFor="follow-card-tagline">
          <span className="quote-card-control-label">副文案</span>
          <input
            id="follow-card-tagline"
            className="text-input"
            placeholder="一句补充说明（可选）"
            value={tagline}
            onChange={(event) => setTagline(event.target.value)}
          />
        </label>
      </div>

      <div className="follow-card-controls">
        <div className="quote-card-control">
          <span className="quote-card-control-label">尺寸</span>
          <div className="quote-card-option-row">
            {(Object.keys(FOLLOW_CARD_PRESETS) as FollowCardPreset[]).map((key) => (
              <button
                key={key}
                id={`follow-card-preset-${key}`}
                type="button"
                className="btn small"
                data-preset={key}
                aria-pressed={preset === key}
                onClick={() => setPreset(key)}
              >
                {FOLLOW_CARD_PRESETS[key].label}
              </button>
            ))}
          </div>
        </div>
        <div className="quote-card-control">
          <label className="quote-card-field" htmlFor="follow-card-theme">
            <span className="quote-card-control-label">主题</span>
            <select
              id="follow-card-theme"
              className="text-input"
              value={theme}
              onChange={(event) => setTheme(event.target.value as StudioTheme)}
            >
              {(Object.keys(THEME_LABELS) as StudioTheme[]).map((key) => (
                <option key={key} value={key}>
                  {THEME_LABELS[key]}
                </option>
              ))}
            </select>
          </label>
          <label className="quote-card-field" htmlFor="follow-card-avatar">
            <span className="quote-card-control-label">头像</span>
            <select
              id="follow-card-avatar"
              className="text-input"
              value={avatarAssetId}
              onChange={(event) => setAvatarAssetId(event.target.value)}
            >
              <option value="">不使用</option>
              {assets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.fileName}
                </option>
              ))}
            </select>
          </label>
          <label className="quote-card-field" htmlFor="follow-card-logo">
            <span className="quote-card-control-label">品牌 Logo</span>
            <select
              id="follow-card-logo"
              className="text-input"
              value={logoAssetId}
              onChange={(event) => setLogoAssetId(event.target.value)}
            >
              <option value="">不使用</option>
              {assets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.fileName}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="follow-card-stage">
        {card ? (
          <>
            <div
              id="follow-card-preview"
              className={`follow-card-preview follow-card-preview--${preset} studio-theme-${theme}`}
              data-preset={preset}
              data-width={spec.width}
              data-height={spec.height}
              data-matrix-size={card.qr.size}
              data-module-count={moduleCount}
              data-quiet-zone={card.quietZone}
            >
              {handle.trim().length > 0 ? (
                <span className="follow-card-preview-handle">{handle.trim()}</span>
              ) : null}
              <div className="follow-card-preview-qr">
                <svg
                  className="follow-qr-svg"
                  viewBox={`${offset} ${offset} ${view} ${view}`}
                  preserveAspectRatio="xMidYMid meet"
                  shapeRendering="crispEdges"
                  role="img"
                  aria-label="关注二维码预览"
                >
                  <rect
                    className="follow-qr-light"
                    x={offset}
                    y={offset}
                    width={view}
                    height={view}
                  />
                  {card.qr.cells.map((cell, index) =>
                    cell === 1 ? (
                      <rect
                        key={index}
                        className="follow-qr-module"
                        x={index % card.qr.size}
                        y={Math.floor(index / card.qr.size)}
                        width={1}
                        height={1}
                      />
                    ) : null,
                  )}
                </svg>
              </div>
              <p id="follow-card-caption-text" className="follow-card-preview-caption">
                {card.caption.text}
              </p>
              {card.tagline.text.length > 0 ? (
                <p className="follow-card-preview-tagline">{card.tagline.text}</p>
              ) : null}
            </div>
            <span id="follow-card-preview-size" className="quote-card-size">
              {`${spec.width}×${spec.height}`}
            </span>
          </>
        ) : (
          <p className="empty-line">填写内容后生成二维码预览。</p>
        )}
      </div>
      <StatusLine id="follow-card-status" />
    </section>
  );
}
