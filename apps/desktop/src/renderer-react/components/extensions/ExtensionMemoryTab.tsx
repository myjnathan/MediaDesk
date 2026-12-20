// Creator memory management tab inside Extension Center: master toggle, browse
// saved memories, add new profile/note entries, inline edit, and delete.

import { useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import type { CreatorState } from "../../../shared/creator-tools.ts";

interface ExtensionMemoryTabProps {
  accountName?: string;
  memoryEnabled: boolean;
  memories: CreatorState["memories"];
  busy: boolean;
  onToggleMemory(enabled: boolean): Promise<void>;
  onRemember(text: string, kind: "profile" | "note", id?: string): Promise<boolean>;
  onForget(id: string): Promise<void>;
}

function normalizeKind(kind: string): "profile" | "note" {
  return kind === "profile" ? "profile" : "note";
}

function kindLabel(kind: string): string {
  return kind === "profile" ? "创作者画像" : "长期备注";
}

export function ExtensionMemoryTab({
  accountName,
  memoryEnabled,
  memories,
  busy,
  onToggleMemory,
  onRemember,
  onForget,
}: ExtensionMemoryTabProps) {
  const [newText, setNewText] = useState("");
  const [newKind, setNewKind] = useState<"profile" | "note">("note");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [editKind, setEditKind] = useState<"profile" | "note">("note");

  const handleAdd = async () => {
    const trimmed = newText.trim();
    if (!trimmed) return;
    const ok = await onRemember(trimmed, newKind);
    if (ok) setNewText("");
  };

  const startEdit = (item: CreatorState["memories"][number]) => {
    setEditingId(item.id);
    setEditText(item.text);
    setEditKind(normalizeKind(item.kind));
  };

  const saveEdit = async () => {
    if (!editingId) return;
    const trimmed = editText.trim();
    if (!trimmed) return;
    const ok = await onRemember(trimmed, editKind, editingId);
    if (ok) {
      setEditingId(null);
      setEditText("");
    }
  };

  return (
    <div id="ext-panel-memory" className="ext-tab-body">
      <div className="ext-section-head">
        <div>
          <h3 className="ext-section-title">创作记忆</h3>
          <p className="ext-section-desc">
            说“记住我喜欢短句”或手动添加。记录保存在本机，相关内容会随请求发给所选写作模型。关闭后停止自动记录和调用。
          </p>
        </div>
        <label className="ext-switch-inline" htmlFor="ext-memory-enabled">
          <span className="ext-muted-text">{memoryEnabled ? "已开启" : "已关闭"}</span>
          <span className="ext-switch">
            <input
              id="ext-memory-enabled"
              type="checkbox"
              checked={memoryEnabled}
              disabled={busy}
              onChange={(event) => void onToggleMemory(event.target.checked)}
            />
            <span className="ext-switch-track" aria-hidden="true" />
          </span>
        </label>
      </div>

      <p id="ext-memory-account" className="ext-memory-account" data-memory-account={accountName ?? "默认账号"}>
        当前账号：<strong>{accountName || "默认账号"}</strong>。偏好与记忆按账号隔离，仅当前账号会用于新任务。
      </p>

      <form
        className="ext-memory-add"
        onSubmit={(event) => {
          event.preventDefault();
          void handleAdd();
        }}
      >
        <select
          id="ext-memory-kind"
          className="select ext-kind-select"
          aria-label="记忆类型"
          value={newKind}
          disabled={busy}
          onChange={(event) => setNewKind(event.target.value === "profile" ? "profile" : "note")}
        >
          <option value="note">长期备注</option>
          <option value="profile">创作者画像</option>
        </select>
        <input
          id="ext-memory-text"
          className="text-input"
          placeholder="输入要记住的偏好或背景…"
          value={newText}
          disabled={busy}
          onChange={(event) => setNewText(event.target.value)}
        />
        <button
          id="btn-ext-memory-add"
          type="submit"
          className="btn small primary"
          disabled={busy || newText.trim().length === 0}
        >
          <Plus aria-hidden="true" size={13} strokeWidth={2} />
          添加
        </button>
      </form>

      {memories.length === 0 ? (
        <p className="ext-empty">还没有保存的记忆条目。</p>
      ) : (
        <ul id="ext-memory-list" className="ext-list">
          {memories.map((item) => {
            const isEditing = !item.expired && editingId === item.id;
            return (
              <li key={item.id + item.at} className="ext-item" data-memory-id={item.id}>
                {isEditing ? (
                  <div className="ext-memory-edit-row">
                    <select
                      className="select ext-kind-select"
                      aria-label="编辑记忆类型"
                      value={editKind}
                      disabled={busy}
                      onChange={(event) => setEditKind(event.target.value === "profile" ? "profile" : "note")}
                    >
                      <option value="note">长期备注</option>
                      <option value="profile">创作者画像</option>
                    </select>
                    <input
                      className="text-input"
                      aria-label="编辑记忆内容"
                      value={editText}
                      disabled={busy}
                      onChange={(event) => setEditText(event.target.value)}
                    />
                    <button
                      type="button"
                      className="btn small primary"
                      disabled={busy || editText.trim().length === 0}
                      onClick={() => void saveEdit()}
                    >
                      <Check aria-hidden="true" size={13} strokeWidth={2} />
                      保存
                    </button>
                    <button
                      type="button"
                      className="btn small ghost"
                      onClick={() => setEditingId(null)}
                    >
                      <X aria-hidden="true" size={13} strokeWidth={2} />
                    </button>
                  </div>
                ) : (
                  <div className="ext-item-main">
                    <div className="ext-item-info">
                      <div className="ext-item-title-row">
                        <span className="ext-tag">{kindLabel(item.kind)}</span>
                        {item.at ? <span className="ext-muted-text">{new Date(item.at).toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "short" })}</span> : null}
                        {item.expired ? <span className="ext-tag ext-tag--warn">已过期</span> : null}
                      </div>
                      <p className="ext-memory-text">{item.text}</p>
                    </div>
                    {!item.expired && <div className="ext-item-controls">
                      <button
                        type="button"
                        className="btn small ghost"
                        aria-label="编辑记忆"
                        disabled={busy}
                        onClick={() => startEdit(item)}
                      >
                        <Pencil aria-hidden="true" size={13} strokeWidth={1.8} />
                        编辑
                      </button>
                      <button
                        type="button"
                        className="btn small ghost ext-danger-btn"
                        aria-label="删除记忆"
                        disabled={busy}
                        onClick={() => void onForget(item.id)}
                      >
                        <Trash2 aria-hidden="true" size={13} strokeWidth={1.8} />
                        删除全部版本
                      </button>
                    </div>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
