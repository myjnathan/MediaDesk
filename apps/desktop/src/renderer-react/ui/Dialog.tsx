import type { ReactNode } from "react";
import { X } from "lucide-react";

interface DialogProps {
  title: string;
  side?: boolean;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}

export function Dialog({ title, side = false, wide = false, onClose, children }: DialogProps) {
  const className = ["md-dialog", side ? "side" : "", wide ? "wide" : ""].filter(Boolean).join(" ");
  return (
    <div
      className="md-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={className} role="dialog" aria-modal="true" aria-label={title}>
        <div className="md-dialog-head">
          <h2>{title}</h2>
          <span className="fill" />
          <button type="button" className="md-icon-btn" aria-label="关闭" title="关闭" onClick={onClose}>
            <X size={18} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
        <div className="md-dialog-body">{children}</div>
      </div>
    </div>
  );
}
