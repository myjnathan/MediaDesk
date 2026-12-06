export interface FakeElectron {
  module: Record<string, unknown>;
  handles: Map<string, (event: unknown, payload: unknown) => Promise<unknown>>;
  windowOptions: () => Record<string, unknown> | undefined;
  loadedFile: () => string | undefined;
  events: Map<string, (...args: unknown[]) => void>;
  ready: () => boolean;
}

export function makeFakeElectron(): FakeElectron {
  const handles = new Map<string, (event: unknown, payload: unknown) => Promise<unknown>>();
  const events = new Map<string, (...args: unknown[]) => void>();
  let options: Record<string, unknown> | undefined;
  let loaded: string | undefined;
  let ready = false;

  class FakeBrowserWindow {
    constructor(opts: Record<string, unknown>) {
      options = opts;
    }
    async loadFile(filePath: string): Promise<void> {
      loaded = filePath;
    }
  }

  const app = {
    whenReady: async () => {
      ready = true;
    },
    on: (event: string, listener: (...args: unknown[]) => void) => {
      events.set(event, listener);
    },
    quit: () => undefined,
  };

  const ipcMain = {
    handle: (channel: string, fn: (event: unknown, payload: unknown) => Promise<unknown>) => {
      handles.set(channel, fn);
    },
  };

  return {
    module: { app, BrowserWindow: FakeBrowserWindow, ipcMain },
    handles,
    windowOptions: () => options,
    loadedFile: () => loaded,
    events,
    ready: () => ready,
  };
}

export function makeFakeOffscreenElectron() {
  const windows: Array<{
    options: Record<string, unknown>;
    urls: string[];
    captures: number;
    destroyed: boolean;
  }> = [];
  class FakeOffscreenWindow {
    readonly record: (typeof windows)[number];
    readonly webContents: { capturePage(): Promise<{ toDataURL(): string }> };

    constructor(options: Record<string, unknown>) {
      this.record = { options, urls: [], captures: 0, destroyed: false };
      windows.push(this.record);
      this.webContents = {
        capturePage: async () => {
          this.record.captures += 1;
          return {
            toDataURL: () => `data:image/png;base64,page-${this.record.captures}`,
          };
        },
      };
    }

    async loadURL(url: string): Promise<void> {
      this.record.urls.push(url);
    }

    destroy(): void {
      this.record.destroyed = true;
    }
  }
  return { module: { BrowserWindow: FakeOffscreenWindow }, windows };
}
