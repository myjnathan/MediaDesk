import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

interface MemoryModalProps {
  open: boolean;
  title: string;
  label: string;
  placeholder?: string;
  initialValue: string;
  maxLength?: number;
  busy?: boolean;
  error?: string;
  saveLabel?: string;
  onSave(value: string): void;
  onClose(): void;
}

export function MemoryModal({
  open,
  title,
  label,
  placeholder,
  initialValue,
  maxLength = 1200,
  busy = false,
  error,
  saveLabel = "保存",
  onSave,
  onClose,
}: MemoryModalProps) {
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    if (open) setValue(initialValue);
  }, [open, initialValue]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!busy) onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="md-memory-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div className="md-memory-modal" role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <h3>{title}</h3>
          <button type="button" aria-label="关闭" disabled={busy} onClick={onClose}>
            <X aria-hidden="true" size={16} strokeWidth={1.8} />
          </button>
        </header>
        <label className="md-memory-label" htmlFor="md-memory-input">{label}</label>
        <textarea
          id="md-memory-input"
          aria-label={label}
          rows={6}
          maxLength={maxLength}
          placeholder={placeholder}
          value={value}
          disabled={busy}
          onChange={(event) => setValue(event.target.value)}
        />
        {error ? <p className="md-source-error" role="alert">{error}</p> : null}
        <div className="md-memory-actions">
          <button type="button" disabled={busy} onClick={onClose}>取消</button>
          <button type="button" className="md-memory-primary" disabled={busy} onClick={() => onSave(value)}>
            {busy ? "正在保存…" : saveLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
