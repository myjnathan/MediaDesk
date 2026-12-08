import { BRAND_KIT_ROLES, useBrandKitStore } from "../../stores/brand-kit-store.ts";
import { StatusLine } from "../StatusLine.tsx";

const PREVIEW_CARDS = [
  { key: "quote", label: "金句卡片" },
  { key: "code", label: "代码卡片" },
  { key: "chart", label: "数据图表" },
  { key: "cover", label: "公众号封面" },
] as const;

function PaletteSwatch({ hex, coverage }: { hex: string; coverage: number }) {
  return (
    <span
      className="brand-kit-swatch"
      data-color={hex}
      title={`${hex} · ${Math.round(coverage * 100)}%`}
    >
      <input
        className="brand-kit-swatch-chip"
        type="color"
        value={hex}
        aria-label={hex}
        tabIndex={-1}
        disabled
      />
      <span className="brand-kit-swatch-label">{`${hex}`}</span>
    </span>
  );
}

export function BrandKitPanel() {
  const open = useBrandKitStore((state) => state.open);
  const kits = useBrandKitStore((state) => state.kits);
  const activeId = useBrandKitStore((state) => state.activeId);
  const limit = useBrandKitStore((state) => state.limit);
  const fontPairs = useBrandKitStore((state) => state.fontPairs);
  const name = useBrandKitStore((state) => state.name);
  const colors = useBrandKitStore((state) => state.colors);
  const fontPairId = useBrandKitStore((state) => state.fontPairId);
  const logoAssetId = useBrandKitStore((state) => state.logoAssetId);
  const mediaAssets = useBrandKitStore((state) => state.mediaAssets);
  const palette = useBrandKitStore((state) => state.palette);
  const preview = useBrandKitStore((state) => state.preview);
  const warnings = useBrandKitStore((state) => state.warnings);
  const pending = useBrandKitStore((state) => state.pending);
  const loading = useBrandKitStore((state) => state.loading);
  const saving = useBrandKitStore((state) => state.saving);
  const setName = useBrandKitStore((state) => state.setName);
  const setColor = useBrandKitStore((state) => state.setColor);
  const setFontPairId = useBrandKitStore((state) => state.setFontPairId);
  const chooseLogo = useBrandKitStore((state) => state.chooseLogo);
  const save = useBrandKitStore((state) => state.save);
  const confirmApply = useBrandKitStore((state) => state.confirmApply);
  const dismissWarning = useBrandKitStore((state) => state.dismissWarning);
  const applyKit = useBrandKitStore((state) => state.applyKit);
  const removeKit = useBrandKitStore((state) => state.removeKit);
  const startNew = useBrandKitStore((state) => state.startNew);
  const close = useBrandKitStore((state) => state.close);

  if (!open) return null;

  const exportQuote = (): void => {
    const png = preview?.previews.quote.pngDataUrl;
    if (!png) return;
    const anchor = document.createElement("a");
    anchor.href = png;
    anchor.download = "brand-quote.png";
    anchor.click();
  };

  const full = kits.length >= limit;
  const images = preview?.previews;

  return (
    <section className="brand-kit-panel" id="brand-kit-panel">
      <div className="section-head">
        <div>
          <h3>品牌资料</h3>
          <p className="section-hint" id="brand-kit-hint">
            {`本地品牌套件 · ${kits.length}/${limit}`}
          </p>
        </div>
        <div className="button-row">
          <button id="btn-brand-kit-new" type="button" className="btn small" onClick={startNew}>
            新建
          </button>
          <button
            id="btn-brand-kit-save"
            type="button"
            className="btn small"
            disabled={saving || !colors}
            onClick={() => void save(false)}
          >
            保存
          </button>
          <button
            id="btn-brand-kit-apply"
            type="button"
            className="btn small primary"
            disabled={saving || !colors}
            onClick={() => void save(true)}
          >
            保存并应用
          </button>
          <button id="btn-brand-kit-close" type="button" className="btn small ghost" onClick={close}>
            关闭
          </button>
        </div>
      </div>

      <div className="brand-kit-editor">
        <div className="brand-kit-field">
          <label className="brand-kit-control" htmlFor="brand-kit-name">
            <span className="brand-kit-control-label">品牌名称</span>
            <input
              id="brand-kit-name"
              className="text-input"
              value={name}
              placeholder="我的品牌"
              maxLength={40}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="brand-kit-control" htmlFor="brand-kit-logo">
            <span className="brand-kit-control-label">Logo（来自素材库）</span>
            <select
              id="brand-kit-logo"
              className="text-input"
              value={logoAssetId}
              onChange={(event) => void chooseLogo(event.target.value)}
            >
              <option value="">不使用 Logo</option>
              {mediaAssets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.fileName}
                </option>
              ))}
            </select>
          </label>
          <label className="brand-kit-control" htmlFor="brand-kit-font">
            <span className="brand-kit-control-label">字体搭配</span>
            <select
              id="brand-kit-font"
              className="text-input"
              value={fontPairId}
              onChange={(event) => setFontPairId(event.target.value)}
            >
              {fontPairs.map((pair) => (
                <option key={pair.id} value={pair.id}>
                  {pair.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {colors ? (
          <div className="brand-kit-role-grid">
            {BRAND_KIT_ROLES.map(({ role, label }) => (
              <label key={role} className="brand-kit-role" htmlFor={`brand-kit-color-${role}`}>
                <span className="brand-kit-control-label">{label}</span>
                <input
                  id={`brand-kit-color-${role}`}
                  className="brand-kit-color-input"
                  type="color"
                  value={colors[role]}
                  onChange={(event) => setColor(role, event.target.value)}
                />
              </label>
            ))}
          </div>
        ) : (
          <p className="empty-line">正在读取品牌颜色…</p>
        )}

        {palette.length > 0 ? (
          <div className="brand-kit-palette" id="brand-kit-palette">
            <span className="brand-kit-control-label">Logo 主色</span>
            <div className="brand-kit-swatches">
              {palette.map((entry) => (
                <PaletteSwatch key={entry.hex} hex={entry.hex} coverage={entry.coverage} />
              ))}
            </div>
          </div>
        ) : null}

        {warnings.length > 0 ? (
          <div className="brand-kit-warning" id="brand-kit-warning">
            <p className="brand-kit-warning-title">对比度提醒</p>
            <ul className="brand-kit-warning-list">
              {warnings.map((warning) => (
                <li key={warning.role} data-role={warning.role}>
                  {`${warning.role}: ${warning.requested} → ${warning.adjusted} (${warning.ratio}:1)`}
                </li>
              ))}
            </ul>
            {pending ? (
              <div className="button-row">
                <button
                  id="btn-brand-kit-confirm"
                  type="button"
                  className="btn small primary"
                  disabled={saving}
                  onClick={() => void confirmApply()}
                >
                  使用校正后的颜色
                </button>
                <button
                  id="btn-brand-kit-cancel"
                  type="button"
                  className="btn small ghost"
                  onClick={dismissWarning}
                >
                  取消
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="brand-kit-preview" id="brand-kit-preview-matrix">
        {PREVIEW_CARDS.map((card) => {
          const data = images?.[card.key];
          return (
            <figure key={card.key} className="brand-kit-preview-card">
              {data?.pngDataUrl ? (
                <img
                  id={`brand-kit-preview-${card.key}`}
                  className="brand-kit-preview-image"
                  src={data.pngDataUrl}
                  alt={`${card.label}预览`}
                />
              ) : (
                <span className="brand-kit-preview-empty">{loading ? "生成中…" : "暂无预览"}</span>
              )}
              <figcaption className="brand-kit-preview-caption">{card.label}</figcaption>
            </figure>
          );
        })}
        <div className="button-row">
          <button
            id="btn-brand-kit-export-quote"
            type="button"
            className="btn small"
            disabled={!preview?.previews.quote.pngDataUrl}
            onClick={exportQuote}
          >
            导出 PNG
          </button>
        </div>
      </div>

      <div className="brand-kit-list" id="brand-kit-list">
        <span className="brand-kit-control-label">已保存</span>
        {kits.length === 0 ? (
          <p className="empty-line">还没有品牌资料。</p>
        ) : (
          kits.map((kit) => (
            <div
              key={kit.id}
              className="brand-kit-kit"
              data-kit-id={kit.id}
              data-active={kit.id === activeId ? "true" : "false"}
            >
              <span className="brand-kit-kit-name">{kit.name}</span>
              <span className="brand-kit-kit-dots" aria-hidden="true">
                {BRAND_KIT_ROLES.map(({ role }) => (
                  <input
                    key={role}
                    className="brand-kit-dot"
                    type="color"
                    value={kit.colors[role]}
                    aria-label={role}
                    tabIndex={-1}
                    disabled
                  />
                ))}
              </span>
              <div className="button-row">
                <button
                  id={`btn-brand-kit-apply-${kit.id}`}
                  type="button"
                  className="btn small"
                  disabled={saving || kit.id === activeId}
                  onClick={() => void applyKit(kit.id)}
                >
                  应用
                </button>
                <button
                  id={`btn-brand-kit-delete-${kit.id}`}
                  type="button"
                  className="btn small ghost"
                  onClick={() => void removeKit(kit.id)}
                >
                  删除
                </button>
              </div>
            </div>
          ))
        )}
        {full ? <p className="section-hint">已达上限，请先删除一套再新建。</p> : null}
      </div>

      <StatusLine id="brand-kit-status" />
    </section>
  );
}
