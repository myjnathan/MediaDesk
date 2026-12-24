import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import "../renderer/design-tokens.css";
import "./ui/dsh-workbench-surface.css";
import "./workbench-status-preview.css";
import { DshWorkbenchSurface } from "./ui/DshWorkbenchSurface.tsx";
import type { WorkbenchPresentation } from "../shared/dsh-workbench.ts";

function Preview() {
  const [phase, setPhase] = useState<WorkbenchPresentation["phase"]>("loading");
  const [retries, setRetries] = useState(0);
  const presentation: WorkbenchPresentation = phase === "loading"
    ? { phase, message: "正在加载官方创作工作台…", canRetry: false, visible: false }
    : phase === "error"
      ? { phase, message: "官方工作台页面加载失败，可显式重试。", canRetry: true, visible: false }
      : { phase: "ready", message: "", canRetry: false, visible: true };
  async function retry() {
    setRetries(value => value + 1);
    setPhase("loading");
    await new Promise(resolve => setTimeout(resolve, 120));
    setPhase("error");
  }
  return (
    <main className="workbench-status-preview">
      <aside>
        <strong>状态表面预览</strong>
        <span>开发隔离入口，尚未接入产品创作工作区</span>
        <div>
          <button type="button" onClick={() => setPhase("loading")}>加载</button>
          <button type="button" onClick={() => setPhase("error")}>错误</button>
          <button type="button" onClick={() => setPhase("ready")}>就绪占位</button>
        </div>
        <output data-retry-count={retries}>显式重试次数：{retries}</output>
      </aside>
      <section className="workbench-status-preview-stage">
        <DshWorkbenchSurface presentation={presentation} onRetry={retry} />
      </section>
    </main>
  );
}

const container = document.getElementById("workbench-status-preview");
if (!container) throw new Error("Missing workbench status preview container");
createRoot(container).render(<StrictMode><Preview /></StrictMode>);
