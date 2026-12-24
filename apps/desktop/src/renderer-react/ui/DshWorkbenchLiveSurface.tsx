import { useEffect, useRef } from "react";
import type { WorkbenchBridge } from "../domain/dsh-workbench-client.ts";
import { useDshWorkbench } from "../use-dsh-workbench.ts";
import { DshWorkbenchSurface } from "./DshWorkbenchSurface.tsx";

export interface DshWorkbenchLiveSurfaceProps {
  /** Optional injected bridge for isolated previews/tests; production uses preload bridge. */
  readonly bridge?: WorkbenchBridge;
  readonly autoStart?: boolean;
  readonly onReady?: () => void;
}

/** Renderer composition: explicit open/start, redacted host presentation, renderer bounds and user retry. */
export function DshWorkbenchLiveSurface({ bridge, autoStart = true, onReady }: DshWorkbenchLiveSurfaceProps) {
  const { presentation, error, start, retry, layout } = useDshWorkbench(bridge);
  const stage = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  useEffect(() => {
    if (!autoStart || started.current) return;
    started.current = true;
    void start();
    return () => { started.current = false; };
  }, [autoStart, start]);
  useEffect(() => {
    if (presentation.phase === "ready") onReady?.();
  }, [presentation.phase, onReady]);
  useEffect(() => {
    const element = stage.current;
    if (!element || typeof ResizeObserver !== "function") return;
    const report = () => {
      const box = element.getBoundingClientRect();
      if (box.width > 0 && box.height > 0) void layout({ x: 0, y: 0, width: Math.floor(box.width), height: Math.floor(box.height) });
    };
    report();
    const observer = new ResizeObserver(report);
    observer.observe(element);
    return () => observer.disconnect();
  }, [layout]);
  const shown = error && presentation.phase !== "ready"
    ? { phase: "error" as const, message: error, canRetry: true, visible: false }
    : presentation;
  return (
    <div ref={stage} className="md-workbench-live-stage" data-host-phase={presentation.phase}>
      <DshWorkbenchSurface presentation={shown} onRetry={retry} />
    </div>
  );
}
