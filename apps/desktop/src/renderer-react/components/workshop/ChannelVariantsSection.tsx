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
  const setTitle = useVariantStore((state) => state.setTitle);
  const setBody = useVariantStore((state) => state.setBody);
  const save = useVariantStore((state) => state.save);
  const restore = useVariantStore((state) => state.restore);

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
            disabled={!selectedDraftId || !validation.ok}
            onClick={() => void save(selectedDraftId)}
          >
            保存版本
          </button>
          <button
            id="btn-restore-master-variant"
            type="button"
            className="btn small"
            disabled={!selectedDraftId}
            onClick={() => void restore(selectedDraftId)}
          >
            恢复主稿
          </button>
        </div>
      </div>

      <label className="variant-field" htmlFor="variant-title">
        <span>标题</span>
        <input
          id="variant-title"
          className="text-input"
          type="text"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <span
        id="variant-title-count"
        className="variant-counter"
        data-over={String(titleField?.overLimit ?? false)}
      >
        {counterText(titleField)}
      </span>

      <label className="variant-field" htmlFor="variant-body">
        <span>正文</span>
        <textarea
          id="variant-body"
          className="text-area"
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
      </label>
      <span
        id="variant-body-count"
        className="variant-counter"
        data-over={String(bodyField?.overLimit ?? false)}
      >
        {counterText(bodyField)}
      </span>

      <StatusLine id="variant-status" />
      {validation.ok ? null : (
        <p id="variant-error" className="variant-error" role="alert">
          {validation.message}
        </p>
      )}
    </div>
  );
}
