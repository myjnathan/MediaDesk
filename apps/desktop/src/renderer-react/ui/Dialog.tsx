import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

const dialogStack: symbol[] = [];

interface DialogProps {
  title: string;
  side?: boolean;
  wide?: boolean;
  onClose: () => void;
  onEscape?: () => void;
  children: ReactNode;
}

export function Dialog({ title, side = false, wide = false, onClose, onEscape, children }: DialogProps) {
  const escapeRef = useRef(onEscape ?? onClose);
  escapeRef.current = onEscape ?? onClose;

  useEffect(() => {
    const token = Symbol("dialog");
    dialogStack.push(token);
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing) return;
      if (dialogStack[dialogStack.length - 1] !== token) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      escapeRef.current();
    }
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      const index = dialogStack.indexOf(token);
      if (index >= 0) dialogStack.splice(index, 1);
    };
  }, []);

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
