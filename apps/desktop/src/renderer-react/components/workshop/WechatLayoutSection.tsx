import { prepareWechatMedia } from "../../../../../../packages/core/src/studio/wechat-media.ts";
import { parseMarkdown } from "../../../../../../packages/core/src/studio/markdown.ts";
import { useEffect, useMemo, useRef } from "react";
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
import { FootnoteInline, FootnoteListPreview } from "./wechat-footnote-preview.tsx";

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
  numbers,
}: {
  block: MarkdownBlock;
  preset: LayoutPreset;
  dividerNumber: number;
  numbers: Map<string, number> | null;
}) {
  const inline = (text: string) =>
    numbers ? <FootnoteInline text={text} numbers={numbers} /> : text;
  switch (block.type) {
    case "heading":
      return (
        <p className="wechat-preview-heading" data-level={block.level}>
          {inline(block.text)}
        </p>
      );
    case "paragraph":
      return <p className="wechat-preview-paragraph">{inline(block.text)}</p>;
    case "quote":
      return <blockquote className="wechat-preview-quote">{inline(block.text)}</blockquote>;
    case "list": {
      const items = block.items.map((item, index) => (
        <li key={index} className="wechat-preview-list-item">
          {inline(item)}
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
  const markdown = useWorkshopStore((state) => state.editorContent);
  const pending = useMemo(() => markdown.includes("![") ? prepareWechatMedia(parseMarkdown(markdown)).pending : [], [markdown]);
  const theme = useStudioStore((state) => state.theme);
  const presetId = useStudioStore((state) => state.presetId);
  const layout = useStudioStore((state) => state.layout);
  const blocks = useStudioStore((state) => state.wechatBlocks);
  const wechatHtml = useStudioStore((state) => state.wechatHtml);
  const footnotes = useStudioStore((state) => state.footnotes);
  const wechatFootnotes = useStudioStore((state) => state.wechatFootnotes);
  const setPreset = useStudioStore((state) => state.setPreset);
  const setLayout = useStudioStore((state) => state.setLayout);
  const setFootnotes = useStudioStore((state) => state.setFootnotes);
  const syncLayoutForDraft = useStudioStore((state) => state.syncLayoutForDraft);
  const renderWechat = useStudioStore((state) => state.renderWechat);
  const copyWechatSource = useStudioStore((state) => state.copyWechatSource);
  const copyWechatRich = useStudioStore((state) => state.copyWechatRich);
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);

  const previewRef = useRef<HTMLDivElement>(null);
  const preset = presetById(presetId);
  const numberByUrl = useMemo(
    () => new Map(wechatFootnotes.map((entry) => [entry.url, entry.number])),
    [wechatFootnotes],
  );
  const activeNumbers = footnotes ? numberByUrl : null;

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
      {pending.length > 0 && (
        <aside className="wechat-pending" role="status">
          <strong>待补图 · {pending.length} 张</strong>
          <div>{pending.join("　")}</div>
          <div>复制后，请在公众号编辑器里用原图替换对应占位。图片未上传。</div>
        </aside>
      )}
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
        <label className="field-inline wechat-control">
          链接转脚注
          <input
            id="wechat-footnotes-toggle"
            type="checkbox"
            checked={footnotes}
            onChange={(event) => setFootnotes(event.target.checked)}
          />
        </label>
        <span id="wechat-footnote-count" className="wechat-footnote-count" data-active={footnotes}>
          {footnotes ? `已转换 ${wechatFootnotes.length} 个外部链接` : "关闭"}
        </span>
      </div>

      <div
        id="wechat-preview"
        ref={previewRef}
        className={`wechat-preview studio-theme-${theme}`}
        data-preset={preset.id}
        data-empty={blocks.length === 0 ? "true" : "false"}
      >
        {blocks.length === 0 ? (
          <p className="wechat-preview-empty">生成后在此预览排版效果。</p>
        ) : (
          <>
            {blocks.map((block, index) => {
              if (block.type === "divider") dividerCount += 1;
              return (
                <PreviewBlock
                  key={index}
                  block={block}
                  preset={preset}
                  dividerNumber={dividerCount}
                  numbers={activeNumbers}
                />
              );
            })}
            <FootnoteListPreview entries={activeNumbers ? wechatFootnotes : []} />
          </>
        )}
      </div>

      <textarea
        id="wechat-output"
        className="text-area code-area"
        readOnly
        value={wechatHtml}
        data-empty={wechatHtml.length === 0 ? "true" : "false"}
        placeholder="生成后可复制带内联样式的公众号 HTML。"
      />
      <StatusLine id="wechat-status" />
    </div>
  );
}
