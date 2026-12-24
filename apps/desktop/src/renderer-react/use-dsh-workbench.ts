import { useCallback, useEffect, useRef, useState } from "react";
import type { WorkbenchPresentation } from "../shared/dsh-workbench.ts";
import { DshWorkbenchClient, type WorkbenchBounds, type WorkbenchBridge } from "./domain/dsh-workbench-client.ts";
import { errorText } from "./ipc.ts";

export interface DshWorkbenchView {
  readonly presentation: WorkbenchPresentation;
  readonly error: string;
  start(): Promise<void>;
  retry(): Promise<void>;
  layout(bounds: WorkbenchBounds): Promise<void>;
}
const IDLE: WorkbenchPresentation = Object.freeze({ phase: "idle", message: "", canRetry: false, visible: false });

/** Subscribes once to host presentation; never talks to the official Web page directly. */
export function useDshWorkbench(bridge?: WorkbenchBridge): DshWorkbenchView {
  const client = useRef<DshWorkbenchClient | null>(null);
  const [presentation, setPresentation] = useState<WorkbenchPresentation>(IDLE);
  const [error, setError] = useState("");
  const busy = useRef(false);
  useEffect(() => {
    let active = true;
    const current = new DshWorkbenchClient(bridge ?? window.creatorhub);
    client.current = current;
    const unsubscribe = current.subscribe(value => { if (active) setPresentation(value); });
    void current.connect().catch(reason => { if (active) setError(errorText(reason)); });
    return () => {
      active = false;
      unsubscribe();
      if (client.current === current) client.current = null;
      void current.dispose().catch(() => undefined);
    };
  }, [bridge]);
  const run = useCallback(async (action: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    setError("");
    try { await action(); }
    catch (reason) { setError(errorText(reason)); }
    finally { busy.current = false; }
  }, []);
  const start = useCallback(() => run(() => client.current?.start() ?? Promise.resolve()), [run]);
  const retry = useCallback(() => run(() => client.current?.retry() ?? Promise.resolve()), [run]);
  const layout = useCallback((bounds: WorkbenchBounds) => run(() => client.current?.layout(bounds) ?? Promise.resolve()), [run]);
  return { presentation, error, start, retry, layout };
}
