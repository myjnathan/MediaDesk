export type FinderFocus =
  | { kind: "work"; id: string; accountKey: string }
  | { kind: "source"; folderId: string; relPath: string; accountKey: string }
  | { kind: "wiki"; topicId: string; accountKey: string };

const EVENT = "studio-finder-focus";
let pending: FinderFocus | null = null;

function hasWindow(): boolean {
  return typeof window !== "undefined";
}

export function requestFinderFocus(focus: FinderFocus): void {
  pending = focus;
  if (hasWindow()) window.dispatchEvent(new CustomEvent<FinderFocus>(EVENT, { detail: focus }));
}

export function takeFinderFocus<K extends FinderFocus["kind"]>(
  kind: K,
  accountKey: string,
): Extract<FinderFocus, { kind: K }> | null {
  if (!pending || pending.kind !== kind) return null;
  if (pending.accountKey !== accountKey) {
    pending = null;
    return null;
  }
  const focus = pending as Extract<FinderFocus, { kind: K }>;
  pending = null;
  return focus;
}

export function consumeFinderFocus(focus: FinderFocus): void {
  if (pending === focus) pending = null;
}

export function subscribeFinderFocus(handler: (focus: FinderFocus) => void): () => void {
  if (!hasWindow()) return () => undefined;
  const listener = (event: Event) => {
    const focus = (event as CustomEvent<FinderFocus>).detail;
    if (focus && typeof focus.kind === "string") handler(focus);
  };
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
