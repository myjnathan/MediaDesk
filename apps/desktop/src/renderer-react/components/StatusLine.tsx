import { useWorkspaceStore } from "../stores/workspace-store.ts";

interface StatusLineProps {
  id: string;
  className?: string;
}

export function StatusLine({ id, className }: StatusLineProps) {
  const entry = useWorkspaceStore((state) => state.statuses[id]);
  return (
    <p id={id} className={className ?? "status-line"} data-tone={entry?.tone ?? ""} role="status">
      {entry?.text ?? ""}
    </p>
  );
}
