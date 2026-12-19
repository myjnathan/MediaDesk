// Skills management tab inside the minimalist Extension Center: toggle enabled
// state, inspect full SKILL.md body, import custom SKILL.md, and remove custom
// skills. All Chinese UI, token-only styling.

import { useState, type ChangeEvent } from "react";
import { ChevronDown, ChevronUp, FileUp, Plus, Trash2 } from "lucide-react";
import type { CreatorState } from "../../../shared/creator-tools.ts";

interface ExtensionSkillsTabProps {
  skills: CreatorState["skills"];
  busy: boolean;
  onToggle(id: string, enabled: boolean): Promise<void>;
  onImport(markdown: string): Promise<boolean>;
  onRemove(id: string): Promise<void>;
}

export function ExtensionSkillsTab({
  skills,
  busy,
  onToggle,
  onImport,
  onRemove,
}: ExtensionSkillsTabProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [markdown, setMarkdown] = useState("");
  const [fileHint, setFileHint] = useState("");

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 256 * 1024) { setFileHint("文件太大，请选择精简的 SKILL.md"); return; }
    try {
      const text = await file.text();
      setMarkdown(text);
      setFileHint(`已载入 ${file.name}`);
      setImportOpen(true);
    } catch {
      setFileHint("读取文件失败，请直接粘贴 SKILL.md 内容。");
    }
    event.target.value = "";
  };

  const handleImportSubmit = async () => {
    const trimmed = markdown.trim();
    if (!trimmed) return;
    const ok = await onImport(trimmed);
    if (ok) {
      setMarkdown("");
      setFileHint("");
      setImportOpen(false);
    }
  };

  return (
    <div id="ext-panel-skills" className="ext-tab-body">
      <div className="ext-section-head">
        <div>
          <h3 className="ext-section-title">写作与工作流技能</h3>
          <p className="ext-section-desc">内置技能按题材匹配。导入后输入 /技能名 调用，仅使用文字规范，不执行脚本。</p>
        </div>
        <button
          id="btn-ext-skill-import-toggle"
          type="button"
          className="btn small"
          aria-expanded={importOpen}
          onClick={() => setImportOpen((open) => !open)}
        >
          <Plus aria-hidden="true" size={13} strokeWidth={2} />
          导入 SKILL.md
        </button>
      </div>

      {importOpen ? (
        <div className="ext-import-box">
          <div className="ext-import-row">
            <label className="btn small ext-file-label" htmlFor="ext-skill-file">
              <FileUp aria-hidden="true" size={13} strokeWidth={1.8} />
              选择本地 .md 文件
            </label>
            <input
              id="ext-skill-file"
              className="sr-only"
              type="file"
              accept=".md,.markdown,text/markdown"
              onChange={(event) => void handleFileChange(event)}
            />
            {fileHint ? <span className="ext-muted-text">{fileHint}</span> : null}
          </div>
          <textarea
            id="ext-skill-markdown"
            className="text-area ext-code-input"
            rows={5}
            placeholder={"粘贴 SKILL.md 内容（含名称、说明与规则正文）…"}
            value={markdown}
            onChange={(event) => setMarkdown(event.target.value)}
          />
          <div className="ext-inline-actions">
            <button
              id="btn-ext-skill-import"
              type="button"
              className="btn small primary"
              disabled={busy || markdown.trim().length === 0}
              onClick={() => void handleImportSubmit()}
            >
              确认导入
            </button>
            <button
              type="button"
              className="btn small ghost"
              onClick={() => {
                setImportOpen(false);
                setFileHint("");
              }}
            >
              取消
            </button>
          </div>
        </div>
      ) : null}

      {skills.length === 0 ? (
        <p className="ext-empty">暂无已安装技能，点击右上角导入 SKILL.md。</p>
      ) : (
        <ul id="ext-skill-list" className="ext-list">
          {skills.map((skill) => {
            const expanded = expandedId === skill.id;
            return (
              <li key={skill.id} className="ext-item" data-skill-id={skill.id}>
                <div className="ext-item-main">
                  <div className="ext-item-info">
                    <div className="ext-item-title-row">
                      <span className="ext-item-name">{skill.name}</span>
                      <span className="ext-tag">{skill.builtin ? "内置" : "自定义"}</span>
                    </div>
                    {skill.description ? (
                      <p className="ext-item-desc">{skill.description}</p>
                    ) : null}
                  </div>

                  <div className="ext-item-controls">
                    <button
                      type="button"
                      className="btn small ghost"
                      aria-expanded={expanded}
                      onClick={() => setExpandedId(expanded ? null : skill.id)}
                    >
                      {expanded ? (
                        <ChevronUp aria-hidden="true" size={13} strokeWidth={1.8} />
                      ) : (
                        <ChevronDown aria-hidden="true" size={13} strokeWidth={1.8} />
                      )}
                      查看
                    </button>
                    {!skill.builtin ? (
                      <button
                        type="button"
                        className="btn small ghost ext-danger-btn"
                        aria-label={`移除技能 ${skill.name}`}
                        disabled={busy}
                        onClick={() => void onRemove(skill.id)}
                      >
                        <Trash2 aria-hidden="true" size={13} strokeWidth={1.8} />
                        移除
                      </button>
                    ) : null}
                    <label className="ext-switch" aria-label={`${skill.enabled ? "停用" : "启用"} ${skill.name}`}>
                      <input
                        id={`skill-toggle-${skill.id}`}
                        type="checkbox"
                        checked={skill.enabled}
                        disabled={busy}
                        onChange={(event) => void onToggle(skill.id, event.target.checked)}
                      />
                      <span className="ext-switch-track" aria-hidden="true" />
                    </label>
                  </div>
                </div>

                {expanded ? (
                  <div className="ext-skill-detail">
                    {skill.source ? (
                      <p className="ext-skill-source">{`来源：${skill.source}`}</p>
                    ) : null}
                    <pre className="ext-skill-body">{skill.body || "（无正文内容）"}</pre>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
