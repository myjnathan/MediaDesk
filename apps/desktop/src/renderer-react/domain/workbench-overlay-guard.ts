type PreHide = () => void;
let current: PreHide | null = null;

/** Registers the active workbench's immediate hide path; returns an identity-safe release. */
export function registerWorkbenchPreHide(hide: PreHide): () => void {
  current = hide;
  return () => { if (current === hide) current = null; };
}

/** Called synchronously by host navigation/modal actions before new overlay state is committed. */
export function hideWorkbenchBeforeOverlay(): void {
  try { current?.(); } catch { /* a disposed renderer cannot block host navigation */ }
}
