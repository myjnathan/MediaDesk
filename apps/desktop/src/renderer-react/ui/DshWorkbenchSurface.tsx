import { useState } from "react";
import { LoaderCircle, RefreshCw, WifiOff } from "lucide-react";
import { workbenchStatusModel, type WorkbenchPresentation } from "../../shared/dsh-workbench.ts";

export interface DshWorkbenchSurfaceProps {
  readonly presentation: WorkbenchPresentation;
  readonly onRetry?: () => void | Promise<unknown>;
}

/** Host-owned presentation for the native official WebContentsView; never embeds a second chat UI. */
export function DshWorkbenchSurface({ presentation, onRetry }: DshWorkbenchSurfaceProps) {
  const [retrying, setRetrying] = useState(false);
  const status = workbenchStatusModel(presentation, retrying);
  async function retry() {
    if (retrying || !status.retryLabel || !onRetry) return;
    setRetrying(true);
    try { await onRetry(); }
    catch { /* The main-process presentation remains the source of error text. */ }
    finally { setRetrying(false); }
  }
  if (status.state === "ready") {
    return <div className="md-workbench-surface" data-phase="ready" data-visible={presentation.visible ? "true" : "false"} aria-label="官方工作台内容区域" />;
  }
  return (
    <div className="md-workbench-surface" data-phase={status.state}>
      <section className={`md-workbench-status is-${status.state}`} role={status.role ?? undefined} aria-live={status.state === "error" ? "assertive" : "polite"} aria-busy={status.busy}>
        {status.icon === "loader" ? (
          <span className="md-workbench-status-icon" aria-hidden="true"><LoaderCircle className="md-workbench-spin" size={24} strokeWidth={1.8} /></span>
        ) : null}
        {status.icon === "error" ? (
          <span className="md-workbench-status-icon is-error" aria-hidden="true"><WifiOff size={24} strokeWidth={1.8} /></span>
        ) : null}
        <h2>{status.title}</h2>
        <p>{status.message}</p>
        {status.retryLabel && onRetry ? (
          <button type="button" className="primary md-workbench-retry" disabled={status.busy} onClick={() => void retry()}>
            {status.busy ? <LoaderCircle className="md-workbench-spin" size={15} aria-hidden="true" /> : <RefreshCw size={15} aria-hidden="true" />}
            {status.retryLabel}
          </button>
        ) : null}
      </section>
    </div>
  );
}
