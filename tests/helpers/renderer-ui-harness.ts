import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const RENDERER_DIR = path.join(REPO_ROOT, "apps/desktop/src/renderer");

export interface FakeElement {
  tagName: string;
  className: string;
  textContent: string;
  hidden: boolean;
  type: string;
  disabled: boolean;
  selected: boolean;
  value: string;
  src: string;
  alt: string;
  dataset: Record<string, string>;
  children: FakeElement[];
  attrs: Map<string, string>;
  listeners: Map<string, Array<() => void>>;
  append(...nodes: FakeElement[]): void;
  replaceChildren(...nodes: FakeElement[]): void;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  addEventListener(event: string, listener: () => void): void;
  click(): void;
}

export function makeFakeElement(tagName: string): FakeElement {
  return {
    tagName,
    className: "",
    textContent: "",
    hidden: false,
    type: "",
    disabled: false,
    selected: false,
    value: "",
    src: "",
    alt: "",
    dataset: {},
    children: [],
    attrs: new Map<string, string>(),
    listeners: new Map<string, Array<() => void>>(),
    append(...nodes: FakeElement[]): void {
      this.children.push(...nodes);
    },
    replaceChildren(...nodes: FakeElement[]): void {
      this.children = [...nodes];
    },
    setAttribute(name: string, value: string): void {
      this.attrs.set(name, value);
    },
    getAttribute(name: string): string | null {
      return this.attrs.get(name) ?? null;
    },
    addEventListener(event: string, listener: () => void): void {
      const existing = this.listeners.get(event) ?? [];
      existing.push(listener);
      this.listeners.set(event, existing);
    },
    click(): void {
      for (const listener of this.listeners.get("click") ?? []) listener();
    },
  };
}

export interface FakeDocument {
  createElement(tagName: string): FakeElement;
}

export interface UiState {
  activeTab: string;
  subagentsCollapsed: boolean;
  styleOpen: boolean;
  selectedDraftId: string | null;
  editorContent: string;
  editorTitle: string;
  editorDirty: boolean;
  messages: Array<Record<string, unknown>>;
  snapshot: unknown;
}

export interface UiModule {
  TABS: string[];
  createUiState(): UiState;
  setActiveTab(state: UiState, tab: string): UiState;
  toggleSubagents(state: UiState): UiState;
  appendChatMessage(state: UiState, message: Record<string, unknown>): UiState;
  mergeSnapshot(state: UiState, snapshot: unknown): UiState;
  llmPreset(name: string): { baseUrl: string; model: string; apiKey?: string } | null;
  subagentLabel(record: Record<string, unknown>): { typeText: string; stateText: string; tone: string };
  chatReplyFrom(record: Record<string, unknown>): string | null;
  replyIdentity(record: Record<string, unknown>): string;
  createPoller(
    fetchSnapshot: () => Promise<unknown>,
    onSnapshot: (snapshot: unknown) => void,
    timers: {
      setInterval(callback: () => void, intervalMs: number): number;
      clearInterval(handle: number): void;
    },
    intervalMs: number,
    onError?: (error: unknown) => void,
  ): { start(): void; stop(): void };
  renderMcpServerSelect(
    document: FakeDocument,
    select: FakeElement,
    servers: Array<{ id: string; name?: string }>,
    previousKey?: string | null,
  ): string | null;
  renderTabBar(document: FakeDocument, state: UiState): FakeElement;
  renderSubagentList(document: FakeDocument, records: Array<Record<string, unknown>>): FakeElement;
  selectDraft(state: UiState, draft: Record<string, unknown>): UiState;
  setEditorContent(state: UiState, content: string, title?: string): UiState;
  markEditorSaved(state: UiState, result: Record<string, unknown>): UiState;
  applyStudioEditResult(state: UiState, result: Record<string, unknown>): UiState;
  clearDraftSelection(state: UiState): UiState;
  guardrailTone(finding: Record<string, unknown>): string;
  renderDraftList(
    document: FakeDocument,
    drafts: Array<Record<string, unknown>>,
    selectedId: string | null,
  ): FakeElement;
  renderCardPages(document: FakeDocument, pages: Array<Record<string, unknown>>): FakeElement;
  renderGuardrailReport(document: FakeDocument, report: Record<string, unknown>): FakeElement;
  SESSION_STATE_TEXT: Record<string, string>;
  sessionStateText(view: Record<string, unknown> | null | undefined): string;
  sessionNeedsHuman(view: Record<string, unknown> | null | undefined): boolean;
  renderSessionGrid(
    document: FakeDocument,
    views: Array<Record<string, unknown>>,
    onStart?: (platform: string) => void,
  ): FakeElement;
  groupScheduleItems(items: Array<Record<string, unknown>>): {
    days: Array<{ dateKey: string; items: Array<Record<string, unknown>> }>;
    unscheduled: Array<Record<string, unknown>>;
  };
  buildScheduleWeek(
    anchorIso: string,
    items: Array<Record<string, unknown>>,
  ): {
    weekStart: string;
    label: string;
    days: Array<{
      dateKey: string;
      weekday: string;
      dateLabel: string;
      items: Array<Record<string, unknown>>;
    }>;
  };
  scheduleStatusLabel(status: string): string;
  scheduleStatusTone(status: string): string;
  scheduleCatchUpSummary(
    items: Array<Record<string, unknown>>,
    nowIso: string,
    windowMs?: number,
  ): { count: number; message: string | null };
  syncScheduleEmptyState(empty: FakeElement, items: Array<Record<string, unknown>>): FakeElement | null;
  renderScheduleWeek(document: FakeDocument, container: FakeElement, view: unknown): FakeElement;
  renderScheduleList(
    document: FakeDocument,
    container: FakeElement,
    items: Array<Record<string, unknown>>,
  ): FakeElement;
  renderDraftBatchResults(
    document: FakeDocument,
    container: FakeElement,
    results: Array<Record<string, unknown>>,
  ): FakeElement;
}

export async function loadUiState(): Promise<UiModule> {
  const url = pathToFileURL(path.join(RENDERER_DIR, "ui-state.mjs")).href;
  return (await import(url)) as UiModule;
}

export function makeFakeDocument(): FakeDocument {
  return { createElement: (tagName: string) => makeFakeElement(tagName) };
}

export function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

export function makeTimers() {
  let callback: (() => void) | null = null;
  let nextId = 1;
  let current = 0;
  return {
    setInterval(fn: () => void): number {
      callback = fn;
      current = nextId;
      nextId += 1;
      return current;
    },
    clearInterval(handle: number): void {
      if (handle === current) callback = null;
    },
    tick(): void {
      callback?.();
    },
    isActive(): boolean {
      return callback !== null;
    },
  };
}
