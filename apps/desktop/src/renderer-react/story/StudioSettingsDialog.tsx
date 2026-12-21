import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { AccountsPane } from "../panes/AccountsPane.tsx";

export function StudioSettingsDialog({
  open,
  onClose,
  onOpenExtensions,
}: {
  open: boolean;
  onClose(): void;
  onOpenExtensions(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      className="md-settings"
      aria-label="设置"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        <strong>设置</strong>
        <button type="button" aria-label="关闭设置" onClick={onClose}>
          <X aria-hidden="true" size={18} strokeWidth={1.8} />
        </button>
      </header>
      {open && (
        <div className="md-tools">
          <AccountsPane onOpenExtensions={onOpenExtensions} />
        </div>
      )}
    </dialog>
  );
}
