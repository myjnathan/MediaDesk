import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../renderer/design-tokens.css";
import "./ui/dsh-workbench-surface.css";
import { DshWorkbenchLiveSurface } from "./ui/DshWorkbenchLiveSurface.tsx";
import type { WorkbenchBridge } from "./domain/dsh-workbench-client.ts";
import type { WorkbenchPresentation } from "../shared/dsh-workbench.ts";

class PreviewBridge implements WorkbenchBridge {
  listener: ((payload: unknown) => void) | null = null;
  presentation: WorkbenchPresentation = { phase: "idle", message: "", canRetry: false, visible: false };
  retries = 0;
  timer: ReturnType<typeof setTimeout> | undefined;
  onCount: (() => void) | undefined;
  on(channel: string, listener: (payload: unknown) => void) {
    if (channel === "dsh-workbench:presentation") this.listener = listener;
    return () => { if (this.listener === listener) this.listener = null; };
  }
  async invoke(channel: string, payload?: unknown) {
    const op = channel === "dsh:workbench" && payload && typeof payload === "object" ? (payload as { op?: unknown }).op : null;
    if (op === "state") return { ok: true, data: this.presentation };
    if (op === "start" || op === "retry") {
      if (op === "retry") { this.retries += 1; this.onCount?.(); }
      this.emit({ phase: "loading", message: "正在加载官方创作工作台…", canRetry: false, visible: false });
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.emit({ phase: "error", message: "官方工作台页面加载失败，可显式重试。", canRetry: true, visible: false }), op === "retry" ? 120 : 1000);
      return { ok: true, data: this.presentation };
    }
    if (op === "layout") return { ok: true, data: { accepted: true, presentation: this.presentation } };
    if (op === "visible") return { ok: true, data: this.presentation };
    if (op === "dispose") return { ok: true, data: { phase: "idle", message: "", canRetry: false, visible: false } };
    return { ok: false, error: { code: "INVALID_PAYLOAD", message: "预览无效操作" } };
  }
  force(phase: "loading" | "error" | "ready") {
    clearTimeout(this.timer);
    this.emit(phase === "ready"
      ? { phase, message: "", canRetry: false, visible: true }
      : { phase, message: phase === "loading" ? "正在加载官方创作工作台…" : "官方工作台页面加载失败，可显式重试。", canRetry: phase === "error", visible: false });
  }
  emit(next: WorkbenchPresentation) {
    this.presentation = next;
    this.listener?.(next);
  }
}

function Preview() {
  const [bridge] = useState(() => new PreviewBridge());
  const [, refresh] = useState(0);
  useEffect(() => {
    bridge.onCount = () => refresh(value => value + 1);
    return () => { bridge.onCount = undefined; clearTimeout(bridge.timer); };
  }, [bridge]);
  return (
    <main className="workbench-status-preview">
      <aside>
        <strong>状态表面预览</strong>
        <span>开发隔离入口，通过 live hook 与预览桥接；尚未接入产品创作工作区</span>
        <div>
          <button type="button" onClick={() => bridge.force("loading")}>加载</button>
          <button type="button" onClick={() => bridge.force("error")}>错误</button>
          <button type="button" onClick={() => bridge.force("ready")}>就绪占位</button>
        </div>
        <output data-retry-count={bridge.retries}>显式重试次数：{bridge.retries}</output>
      </aside>
      <section className="workbench-status-preview-stage">
        <DshWorkbenchLiveSurface bridge={bridge} />
      </section>
    </main>
  );
}

const container = document.getElementById("workbench-status-preview");
if (!container) throw new Error("Missing workbench status preview container");
createRoot(container).render(<StrictMode><Preview /></StrictMode>);
