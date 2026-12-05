import { isIpcChannel } from "../shared/ipc-contract.ts";
import type { IpcResult } from "../shared/ipc-contract.ts";

export interface CreatorHubBridge {
  readonly invoke: (channel: string, payload?: unknown) => Promise<unknown>;
}

export interface PreloadIpc {
  invoke(channel: string, payload?: unknown): Promise<unknown>;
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
