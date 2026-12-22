import { create } from "zustand";

export type WorkspaceMode = "A" | "B" | "C";
export type StudioTheme = "apple" | "paper" | "ink";

export const CONVERSATION_MIN_WIDTH = 24;
export const CONVERSATION_MAX_WIDTH = 48;
const PARTNER_MIN_SIZE = 0.7;
const PARTNER_MAX_SIZE = 1.25;

function clamp(width: number): number {
  return Math.min(CONVERSATION_MAX_WIDTH, Math.max(CONVERSATION_MIN_WIDTH, Math.round(width)));
}

function clampSize(size: number): number {
  return Math.min(PARTNER_MAX_SIZE, Math.max(PARTNER_MIN_SIZE, Number(size.toFixed(2))));
}

function readStored(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem("studio." + key) ?? null;
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem("studio." + key, value);
  } catch {
    // Storage is optional in headless or restricted environments.
  }
}

function initialMode(): WorkspaceMode {
  const value = readStored("mode");
  return value === "A" || value === "B" || value === "C" ? value : "A";
}

function initialWidth(): number {
  const value = Number(readStored("conversation-width"));
  return Number.isFinite(value) ? clamp(value) : 32;
}

function initialTheme(): StudioTheme {
  const value = readStored("theme");
  return value === "apple" || value === "paper" || value === "ink" ? value : "apple";
}

function initialPartnerName(): string {
  const value = readStored("partner-name");
  return value && value.trim().length > 0 ? value.slice(0, 24) : "Muse";
}

function initialPartnerSize(): number {
  const value = Number(readStored("partner-size"));
  return Number.isFinite(value) ? clampSize(value) : 1;
}

function initialComputerUse(): boolean {
  return readStored("computer-use") !== "off";
}

interface StudioState {
  mode: WorkspaceMode;
  conversationWidth: number;
  theme: StudioTheme;
  partnerName: string;
  partnerSize: number;
  computerUseEnabled: boolean;
  setMode(mode: WorkspaceMode): void;
  setConversationWidth(width: number): void;
  setTheme(theme: StudioTheme): void;
  setPartnerName(name: string): void;
  setPartnerSize(size: number): void;
  setComputerUseEnabled(enabled: boolean): void;
}

export interface StageBarState {
  page: number;
  pageCount: number;
  locked: boolean;
  disabled: boolean;
  move(delta: number): void;
  edit(): void;
  toggleLock(): void;
}

export const useStageBarStore = create<StageBarState>(() => ({
  page: 0,
  pageCount: 0,
  locked: false,
  disabled: true,
  move: () => undefined,
  edit: () => undefined,
  toggleLock: () => undefined,
}));

export const useStudioStore = create<StudioState>((set) => ({
  mode: initialMode(),
  conversationWidth: initialWidth(),
  theme: initialTheme(),
  partnerName: initialPartnerName(),
  partnerSize: initialPartnerSize(),
  computerUseEnabled: initialComputerUse(),
  setMode: (mode) => {
    if (mode !== "A" && mode !== "B" && mode !== "C") return;
    writeStored("mode", mode);
    set({ mode });
  },
  setConversationWidth: (width) => {
    const next = clamp(width);
    writeStored("conversation-width", String(next));
    set({ conversationWidth: next });
  },
  setTheme: (theme) => {
    if (theme !== "apple" && theme !== "paper" && theme !== "ink") return;
    writeStored("theme", theme);
    set({ theme });
  },
  setPartnerName: (name) => {
    const next = name.trim().slice(0, 24) || "Muse";
    writeStored("partner-name", next);
    set({ partnerName: next });
  },
  setPartnerSize: (size) => {
    const next = clampSize(size);
    writeStored("partner-size", String(next));
    set({ partnerSize: next });
  },
  setComputerUseEnabled: (enabled) => {
    writeStored("computer-use", enabled ? "on" : "off");
    set({ computerUseEnabled: enabled });
  },
}));
