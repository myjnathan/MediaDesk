import { useEffect } from "react";
import type { DraftTargetPlatform, VariantFieldLimit } from "../../../shared/ipc-contract.ts";
import { useVariantStore } from "../../stores/variant-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { platformLabel } from "../../domain/labels.ts";
import { StatusLine } from "../StatusLine.tsx";

function fieldOf(
  fields: VariantFieldLimit[],
  field: "title" | "body",
): VariantFieldLimit | undefined {
  return fields.find((item) => item.field === field);
}

function counterText(field: VariantFieldLimit | undefined): string {
  return `剩余 ${field?.remaining ?? 0} / ${field?.limit ?? 0}`;
}

export function ChannelVariantsSection({ platform }: { platform: DraftTargetPlatform }) {
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const title = useVariantStore((state) => state.title);
  const body = useVariantStore((state) => state.body);
  const validation = useVariantStore((state) => state.validation);
  const edit = useVariantStore((state) => state.edit);
  const overrides = useVariantStore((state) => state.overrides);
  const masterTitle = useWorkshopStore((state) => state.editorTitle);
  const masterBody = useWorkshopStore((state) => state.editorContent);
  const disabled = useVariantStore((state) => !selectedDraftId || state.busy || state.failed ||
    state.platform !== platform || state.draftId !== selectedDraftId);
  const save = useVariantStore((state) => state.save);
  const failed = useVariantStore((state) => state.failed);

  useEffect(() => {
    void useVariantStore.getState().sync(selectedDraftId, platform);
  }, [selectedDraftId, platform]);

  const titleField = fieldOf(validation.fields, "title");
  const bodyField = fieldOf(validation.fields, "body");

  return (
    <div className="channel-variants">
      <div className="studio-subhead">
        <h4>{`平台版本 · ${platformLabel(platform)}`}</h4>
        <div className="button-row">
          <button
            id="btn-save-variant"
            type="button"
            className="btn small"
            disabled={disabled || !validation.ok}
            onClick={() => void save(selectedDraftId)}
          >
            保存版本
          </button>
          <button
            id="btn-restore-master-variant"
            type="button"
            className="btn small"
            disabled={disabled}
            onClick={() => void save(selectedDraftId, true)}
          >
            恢复主稿
          </button>
        </div>
      </div>

      <label className="variant-field" htmlFor="variant-title">
        <span>标题 · {overrides.title === undefined ? "跟随主稿" : "平台改写"}</span>
        <input
          id="variant-title"
          className="text-input"
          type="text"
          value={title}
          disabled={disabled}
          onChange={(event) => edit("title", event.target.value)}
        />
      </label>
      {overrides.title !== undefined && (
        <div className="variant-field">
          <details><summary>对照主稿标题</summary><div>{masterTitle || "（空）"}</div></details>
          <button type="button" className="btn small" disabled={disabled} id="reset-variant-title"
            onClick={() => edit("title")}>标题跟随主稿</button>
        </div>
      )}
      <span
        id="variant-title-count"
        className="variant-counter"
        data-over={String(titleField?.overLimit ?? false)}
      >
        {counterText(titleField)}
      </span>

      <label className="variant-field" htmlFor="variant-body">
        <span>正文 · {overrides.body === undefined ? "跟随主稿" : "平台改写"}</span>
        <textarea
          id="variant-body"
          className="text-area"
          value={body}
          disabled={disabled}
          onChange={(event) => edit("body", event.target.value)}
        />
      </label>
      {overrides.body !== undefined && (
        <div className="variant-field">
          <details><summary>对照主稿正文</summary><div>{masterBody || "（空）"}</div></details>
          <button type="button" className="btn small" disabled={disabled} id="reset-variant-body"
            onClick={() => edit("body")}>正文跟随主稿</button>
        </div>
      )}
      <span
        id="variant-body-count"
        className="variant-counter"
        data-over={String(bodyField?.overLimit ?? false)}
      >
        {counterText(bodyField)}
      </span>

      {failed && <button className="btn small" type="button"
        onClick={() => void useVariantStore.getState().sync(selectedDraftId, platform)}>重新加载平台版本</button>}
      <StatusLine id="variant-status" />
      {validation.ok ? null : (
        <p id="variant-error" className="variant-error" role="alert">
          {validation.message}
        </p>
      )}
    </div>
  );
}
