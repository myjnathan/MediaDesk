export type SourceFocusTarget =
  | { kind: "file"; folderId: string; relPath: string }
  | { kind: "wiki"; topicId: string };

let pending: SourceFocusTarget | null = null;
const listeners = new Set<() => void>();

export function requestSourceFocus(target: SourceFocusTarget): void {
  pending = target;
  for (const listener of listeners) listener();
}

export function takeSourceFocus(): SourceFocusTarget | null {
  const next = pending;
  pending = null;
  return next;
}

export function subscribeSourceFocus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
