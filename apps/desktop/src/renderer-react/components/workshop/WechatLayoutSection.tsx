import { useEffect, useRef } from "react";
import {
  LAYOUT_BOUNDS,
  LAYOUT_PRESETS,
  type LayoutPreset,
  type LayoutPresetId,
  type LayoutSettings,
  type MarkdownBlock,
} from "../../../shared/ipc-contract.ts";
import { useStudioStore } from "../../stores/studio-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { StatusLine } from "../StatusLine.tsx";

type NumericLayoutKey = "lineHeight" | "letterSpacing" | "paragraphSpacing" | "firstLineIndent" | "sidePadding";

const CONTROLS: Array<{ key: NumericLayoutKey; id: string; label: string; unit: string }> = [
  { key: "lineHeight", id: "wechat-line-height", label: "行距", unit: "倍" },
  { key: "letterSpacing", id: "wechat-letter-spacing", label: "字距", unit: "px" },
  { key: "paragraphSpacing", id: "wechat-paragraph-spacing", label: "段距", unit: "px" },
  { key: "firstLineIndent", id: "wechat-first-line-indent", label: "首行缩进", unit: "em" },
  { key: "sidePadding", id: "wechat-side-padding", label: "两侧留白", unit: "px" },
];

function presetById(id: LayoutPresetId): LayoutPreset {
  return LAYOUT_PRESETS.find((preset) => preset.id === id) ?? LAYOUT_PRESETS[0]!;
}

function PreviewBlock({
  block,
  preset,
  dividerNumber,
}: {
  block: MarkdownBlock;
  preset: LayoutPreset;
  dividerNumber: number;
}) {
  switch (block.type) {
    case "heading":
      return (
        <p className="wechat-preview-heading" data-level={block.level}>
          {block.text}
        </p>
      );
    case "paragraph":
      return <p className="wechat-preview-paragraph">{block.text}</p>;
    case "quote":
      return <blockquote className="wechat-preview-quote">{block.text}</blockquote>;
    case "list": {
      const items = block.items.map((item, index) => (
        <li key={index} className="wechat-preview-list-item">
          {item}
        </li>
      ));
      return block.ordered ? (
        <ol className="wechat-preview-list">{items}</ol>
      ) : (
        <ul className="wechat-preview-list">{items}</ul>
      );
    }
    case "code":
      return (
        <pre className="wechat-preview-code">
          <code>{block.text}</code>
        </pre>
      );
    case "divider":
      return preset.dividerKind === "numbered" ? (
        <div className="wechat-preview-divider wechat-preview-divider--numbered">
          <span className="wechat-preview-divider-number">{String(dividerNumber).padStart(2, "0")}</span>
          <span className="wechat-preview-divider-line" />
        </div>
      ) : (
        <hr className="wechat-preview-divider" />
      );
  }
}

export function WechatLayoutSection() {
  const theme = useStudioStore((state) => state.theme);
  const presetId = useStudioStore((state) => state.presetId);
  const layout = useStudioStore((state) => state.layout);
  const blocks = useStudioStore((state) => state.wechatBlocks);
  const wechatHtml = useStudioStore((state) => state.wechatHtml);
  const setPreset = useStudioStore((state) => state.setPreset);
  const setLayout = useStudioStore((state) => state.setLayout);
  const syncLayoutForDraft = useStudioStore((state) => state.syncLayoutForDraft);
  const renderWechat = useStudioStore((state) => state.renderWechat);
  const copyWechatSource = useStudioStore((state) => state.copyWechatSource);
  const copyWechatRich = useStudioStore((state) => state.copyWechatRich);
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);

  const previewRef = useRef<HTMLDivElement>(null);
  const preset = presetById(presetId);

  useEffect(() => {
    syncLayoutForDraft(selectedDraftId);
  }, [selectedDraftId, syncLayoutForDraft]);

  useEffect(() => {
    const node = previewRef.current;
    if (node === null) return;
    node.style.setProperty("--wechat-line-height", String(layout.lineHeight));
    node.style.setProperty("--wechat-letter-spacing", `${layout.letterSpacing}px`);
    node.style.setProperty("--wechat-paragraph-spacing", `${layout.paragraphSpacing}px`);
    node.style.setProperty("--wechat-first-line-indent", `${layout.firstLineIndent}em`);
    node.style.setProperty("--wechat-side-padding", `${layout.sidePadding}px`);
    node.style.setProperty("--wechat-text-align", layout.justify ? "justify" : "left");
  }, [layout]);

  let dividerCount = 0;

  return (
    <div className="wechat-layout" data-preset={preset.id}>
      <div className="studio-subhead">
        <h4>公众号排版</h4>
        <div className="button-row wrap">
          <button id="btn-render-wechat" type="button" className="btn small" onClick={() => void renderWechat()}>
            生成 HTML
          </button>
          <button id="btn-copy-wechat" type="button" className="btn small" onClick={() => void copyWechatSource()}>
            复制源码
          </button>
          <button
            id="btn-copy-wechat-rich"
            type="button"
            className="btn small"
            onClick={() => void copyWechatRich()}
          >
            复制排版
          </button>
        </div>
      </div>

      <div id="wechat-presets" className="wechat-presets" role="radiogroup" aria-label="排版预设">
        {LAYOUT_PRESETS.map((option) => (
          <button
            key={option.id}
            id={`wechat-preset-${option.id}`}
            type="button"
            role="radio"
            aria-checked={option.id === preset.id}
            className={`wechat-preset${option.id === preset.id ? " is-selected" : ""}`}
            onClick={() => setPreset(option.id)}
          >
            <span className="wechat-preset-label">{option.label}</span>
            <span className="wechat-preset-desc">{option.description}</span>
          </button>
        ))}
      </div>

      <div className="wechat-controls">
        {CONTROLS.map((control) => (
          <label key={control.key} className="field-inline wechat-control">
            {control.label}
            <input
              id={control.id}
              className="input wechat-control-input"
              type="number"
              min={LAYOUT_BOUNDS[control.key].min}
              max={LAYOUT_BOUNDS[control.key].max}
              step={control.key === "paragraphSpacing" || control.key === "sidePadding" ? 1 : 0.05}
              value={layout[control.key]}
              onChange={(event) => {
                const value = Number(event.target.value);
                if (Number.isFinite(value)) setLayout({ [control.key]: value } as Partial<LayoutSettings>);
              }}
            />
            <span className="wechat-control-unit">{control.unit}</span>
          </label>
        ))}
        <label className="field-inline wechat-control">
          两端对齐
          <input
            id="wechat-justify"
            type="checkbox"
            checked={layout.justify}
            onChange={(event) => setLayout({ justify: event.target.checked })}
          />
        </label>
      </div>

      <div
        id="wechat-preview"
        ref={previewRef}
        className={`wechat-preview studio-theme-${theme}`}
        data-preset={preset.id}
      >
        {blocks.length === 0 ? (
          <p className="wechat-preview-empty">生成后在此预览排版效果。</p>
        ) : (
          blocks.map((block, index) => {
            if (block.type === "divider") dividerCount += 1;
            return <PreviewBlock key={index} block={block} preset={preset} dividerNumber={dividerCount} />;
          })
        )}
      </div>

      <textarea
        id="wechat-output"
        className="text-area code-area"
        readOnly
        value={wechatHtml}
        placeholder="生成后可复制带内联样式的公众号 HTML。"
      />
      <StatusLine id="wechat-status" />
    </div>
  );
}
