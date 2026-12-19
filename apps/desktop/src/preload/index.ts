import { isIpcChannel, isIpcEventChannel } from "../shared/ipc-contract.ts";
import type { IpcResult } from "../shared/ipc-contract.ts";
import { createDomainSurface } from "./domain-surface.ts";
import type { CreatorHubDomainSurface } from "./domain-surface.ts";

export interface CreatorHubBridge {
  readonly invoke: (channel: string, payload?: unknown) => Promise<unknown>;
  readonly on: (channel: string, listener: (payload: unknown) => void) => () => void;
  readonly domains: CreatorHubDomainSurface;
}

export interface PreloadIpc {
  invoke(channel: string, payload?: unknown): Promise<unknown>;
  on?(channel: string, listener: (event: unknown, payload: unknown) => void): void;
  removeListener?(channel: string, listener: (event: unknown, payload: unknown) => void): void;
}

interface ElectronPreloadModule {
  contextBridge?: {
    exposeInMainWorld?: (apiKey: string, api: unknown) => void;
  };
  ipcRenderer?: PreloadIpc;
}

function unknownChannelResult(): IpcResult<never> {
  return { ok: false, error: { code: "UNKNOWN_CHANNEL", message: "Unknown channel" } };
}

export function createPreloadApi(ipc: PreloadIpc): CreatorHubBridge {
  const api: CreatorHubBridge = Object.freeze({
    invoke(channel: string, payload?: unknown): Promise<unknown> {
      if (!isIpcChannel(channel)) {
        return Promise.resolve(unknownChannelResult());
      }
      return ipc.invoke(channel, payload);
    },
    on(channel: string, listener: (payload: unknown) => void): () => void {
      if (!isIpcEventChannel(channel) || typeof ipc.on !== "function") {
        return () => undefined;
      }
      const wrapped = (_event: unknown, payload: unknown) => listener(payload);
      ipc.on(channel, wrapped);
      return () => ipc.removeListener?.(channel, wrapped);
    },
    domains: createDomainSurface((channel, payload) => ipc.invoke(channel, payload)),
  });
  return api;
}

function nodeRequire(): ((id: string) => unknown) | null {
  if (typeof require === "function") {
    return require as (id: string) => unknown;
  }
  return null;
}

export function installPreloadBridge(): boolean {
  if (typeof process === "undefined" || !process.versions) return false;
  if (typeof process.versions.electron !== "string") return false;

  const load = nodeRequire();
  if (!load) return false;

  try {
    const electron = load("electron") as ElectronPreloadModule | null;
    const contextBridge = electron?.contextBridge;
    const ipcRenderer = electron?.ipcRenderer;
    if (!contextBridge?.exposeInMainWorld || !ipcRenderer) return false;
    contextBridge.exposeInMainWorld("creatorhub", createPreloadApi(ipcRenderer));
    return true;
  } catch {
    return false;
  }
}

installPreloadBridge();
