import type { DelegateRow } from "./tasks.ts";

export function createDelegatePoller(
  request: () => Promise<unknown>,
  apply: (rows: DelegateRow[]) => void,
): { poll: () => void; stop: () => void } {
  let active = true;
  let sequence = 0;
  return {
    poll() {
      const current = ++sequence;
      void request().then((rows) => {
        if (active && current === sequence && Array.isArray(rows)) apply(rows as DelegateRow[]);
      }).catch(() => undefined);
    },
    stop() {
      active = false;
      sequence += 1;
    },
  };
}
