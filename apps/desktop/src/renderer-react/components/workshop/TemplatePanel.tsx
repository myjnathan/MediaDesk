import { useEffect, useState } from "react";
import { useTemplatesStore } from "../../stores/templates-store.ts";
import { StatusLine } from "../StatusLine.tsx";

export function TemplatePanel() {
  const open = useTemplatesStore((state) => state.open);
  const mode = useTemplatesStore((state) => state.mode);
  const templates = useTemplatesStore((state) => state.templates);
  const selectedId = useTemplatesStore((state) => state.selectedId);
  const preview = useTemplatesStore((state) => state.preview);
  const loading = useTemplatesStore((state) => state.loading);
  const select = useTemplatesStore((state) => state.select);
  const saveTemplate = useTemplatesStore((state) => state.saveTemplate);
  const remove = useTemplatesStore((state) => state.remove);
  const createDraftFromTemplate = useTemplatesStore((state) => state.createDraftFromTemplate);
  const insertTemplate = useTemplatesStore((state) => state.insertTemplate);
  const close = useTemplatesStore((state) => state.close);

  const selected = templates.find((template) => template.id === selectedId) ?? null;
  const [name, setName] = useState("");
  const [body, setBody] = useState("");

  useEffect(() => {
    setName(selected ? selected.name : "");
    setBody(selected ? selected.body : "");
    // Reset the edit form only when a different template becomes selected.
  }, [selectedId]);

  if (!open) return null;

  return (
    <section className="template-panel" id="template-panel" data-mode={mode}>
      <div className="section-head">
        <div>
          <h3>模板库</h3>
          <p className="section-hint" id="template-summary">
            {loading
              ? "正在读取模板…"
              : `${templates.length} 个模板 · 支持 {{date:YYYY年MM月DD日}} {{cursor}} {{selection}}`}
          </p>
        </div>
        <div className="button-row">
          <button id="btn-template-close" type="button" className="btn small ghost" onClick={close}>
            关闭
          </button>
        </div>
      </div>

      {templates.length === 0 && !loading ? (
        <p className="section-hint" id="template-empty">
          暂无模板。在编辑器中点击「保存为模板」即可建立第一份模板。
        </p>
      ) : (
        <ul id="template-list" className="template-list">
          {templates.map((template) => (
            <li
              key={template.id}
              className={
                template.id === selectedId ? "template-item selected" : "template-item"
              }
              data-template-id={template.id}
            >
              <button
                type="button"
                className="template-select"
                onClick={() => void select(template.id)}
              >
                <span className="template-name">{template.name}</span>
              </button>
              <div className="button-row">
                <button
                  type="button"
                  className="btn small template-new"
                  onClick={() => void createDraftFromTemplate(template.id)}
                >
                  从模板新建
                </button>
                <button
                  type="button"
                  className="btn small template-insert"
                  disabled={mode !== "insert"}
                  onClick={() => void insertTemplate(template.id)}
                >
                  插入到光标
                </button>
                <button
                  type="button"
                  className="btn small ghost template-delete"
                  onClick={() => void remove(template.id)}
                >
                  删除
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {selected ? (
        <div className="template-editor">
          <input
            id="template-name-input"
            className="text-input"
            value={name}
            placeholder="模板名称"
            onChange={(event) => setName(event.target.value)}
          />
          <textarea
            id="template-body-input"
            className="text-area template-body"
            value={body}
            placeholder="模板正文，可包含 {{title}}、{{date}}、{{cursor}} 等变量。"
            onChange={(event) => setBody(event.target.value)}
          />
          <button
            id="btn-template-save"
            type="button"
            className="btn small primary"
            onClick={() => void saveTemplate(selected.id, name, body)}
          >
            保存模板
          </button>
        </div>
      ) : null}

      {preview ? (
        <div
          className="template-preview"
          id="template-preview"
          data-unknown-count={preview.unknownVariables.length}
          data-cursor={preview.cursorOffset === null ? -1 : preview.cursorOffset}
        >
          <pre className="template-preview-text">{preview.text}</pre>
          {preview.unknownVariables.length > 0 ? (
            <p className="template-warning" id="template-warning" data-tone="warn">
              未知变量：{preview.unknownVariables.join("、")}
            </p>
          ) : null}
        </div>
      ) : null}

      <StatusLine id="template-status" />
    </section>
  );
}
