import { useCallback, useEffect, useRef, useState } from "react";
import type { WorkbenchPresentation } from "../shared/dsh-workbench.ts";
import { DshWorkbenchClient, type WorkbenchBounds, type WorkbenchBridge } from "./domain/dsh-workbench-client.ts";
import { registerWorkbenchPreHide } from "./domain/workbench-overlay-guard.ts";
import { errorText } from "./ipc.ts";

export interface DshWorkbenchView {
  readonly presentation: WorkbenchPresentation;
  readonly error: string;
  start(): Promise<void>;
  retry(): Promise<void>;
  layout(bounds: WorkbenchBounds): Promise<void>;
  setVisible(visible: boolean): Promise<void>;
}
const IDLE: WorkbenchPresentation = Object.freeze({ phase: "idle", message: "", canRetry: false, visible: false });
let lifecycle: Promise<void> = Promise.resolve();
let pendingDisposal: ReturnType<typeof setTimeout> | undefined;
function serial<T>(operation: () => Promise<T>): Promise<T> {
  const pending = lifecycle.then(operation, operation);
  lifecycle = pending.then(() => undefined, () => undefined);
  return pending;
}

/** Subscribes once to host presentation; never talks to the official Web page directly. */
export function useDshWorkbench(bridge?: WorkbenchBridge): DshWorkbenchView {
  const client = useRef<DshWorkbenchClient | null>(null);
  const [presentation, setPresentation] = useState<WorkbenchPresentation>(IDLE);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const current = new DshWorkbenchClient(bridge ?? window.creatorhub);
    if (pendingDisposal) { clearTimeout(pendingDisposal); pendingDisposal = undefined; }
    client.current = current;
    const releasePreHide = registerWorkbenchPreHide(() => { if (client.current === current) void current.setVisible(false).catch(() => undefined); });
    const unsubscribe = current.subscribe(value => { if (active) setPresentation(value); });
    void current.connect().catch(reason => { if (active) setError(errorText(reason)); });
    return () => {
      active = false;
      releasePreHide();
      unsubscribe();
      if (client.current === current) client.current = null;
      void serial(async () => { await current.setVisible(false); }).catch(() => undefined);
      if (pendingDisposal) clearTimeout(pendingDisposal);
      pendingDisposal = setTimeout(() => {
        pendingDisposal = undefined;
        void serial(() => current.dispose()).catch(() => undefined);
      }, 120);
    };
  }, [bridge]);
  const run = useCallback(async (action: () => Promise<unknown>) => {
    setError("");
    try { await action(); }
    catch (reason) { setError(errorText(reason)); }
  }, []);
  const start = useCallback(() => run(async () => { await serial(async () => { await client.current?.start(); }); }), [run]);
  const retry = useCallback(() => run(async () => { await serial(async () => { await client.current?.retry(); }); }), [run]);
  const layout = useCallback((bounds: WorkbenchBounds) => run(async () => { await serial(async () => { await client.current?.layout(bounds); }); }), [run]);
  const setVisible = useCallback((visible: boolean) => run(async () => { await serial(async () => { await client.current?.setVisible(visible); }); }), [run]);
  return { presentation, error, start, retry, layout, setVisible };
}
