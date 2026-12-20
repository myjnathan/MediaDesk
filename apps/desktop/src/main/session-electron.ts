import {clickDraftOnly} from "./draft-button.ts";
import { SessionCaptureManager } from "./session-manager.ts";
import {
  MAX_PAGE_TEXT,
  cookieAllowed,
  type SessionProvider,
} from "./session-types.ts";

interface ElectronCookie {
  name: string;
  value: string;
  domain: string;
}

interface ElectronSession {
  cookies: { get(filter: Record<string, unknown>): Promise<ElectronCookie[]> };
  getUserAgent(): string;
}

interface ElectronWebContents {
  getURL(): string;
  getTitle(): string;
  executeJavaScript(code: string): Promise<unknown>;
  on(event: string, listener: () => void): void;
}

interface ElectronBrowserWindow {
  loadURL(url: string): Promise<void>;
  show(): void;
  focus(): void;
  destroy(): void;
  isDestroyed(): boolean;
  webContents: ElectronWebContents;
}

interface ElectronSessionModule {
  session: { fromPartition(partition: string): ElectronSession };
  BrowserWindow: new (options: Record<string, unknown>) => ElectronBrowserWindow;
}

function asElectronSessionModule(value: unknown): ElectronSessionModule | null {
  if (typeof value !== "object" || value === null) return null;
  const candidate = value as Record<string, unknown>;
  const session = candidate.session;
  if (typeof session !== "object" || session === null) return null;
  if (typeof (session as { fromPartition?: unknown }).fromPartition !== "function") return null;
  if (typeof candidate.BrowserWindow !== "function") return null;
  return value as ElectronSessionModule;
}

const READ_PAGE_TEXT_SCRIPT =
  "document.body ? document.body.innerText.slice(0, 4000) : ''";

export function createElectronSessionCapture(
  electron: unknown,
): SessionCaptureManager | null {
  const module = asElectronSessionModule(electron);
  if (!module) return null;

  const provider: SessionProvider = {
    async getCookies(partition, domains) {
      const session = module.session.fromPartition(partition);
      const cookies = await session.cookies.get({});
      return cookies
        .filter(
          (cookie) =>
            typeof cookie.domain === "string" && cookieAllowed(cookie.domain, domains),
        )
        .map((cookie) => ({
          name: cookie.name,
          value: cookie.value,
          domain: cookie.domain,
        }));
    },
    async getUserAgent(partition) {
      return module.session.fromPartition(partition).getUserAgent();
    },
  };

  return new SessionCaptureManager({
    provider,
    createWindow(options) {
      const window = new module.BrowserWindow({
        width: options.width,
        height: options.height,
        show: options.show,
        webPreferences: options.webPreferences,
      });
      return {
        clickDraftOnly:()=>clickDraftOnly(window.webContents),
        loadURL: (url) => window.loadURL(url),
        show: () => window.show(),
        focus: () => window.focus(),
        close: () => window.destroy(),
        isDestroyed: () => window.isDestroyed(),
        currentUrl: () => window.webContents.getURL(),
        pageTitle: () => window.webContents.getTitle(),
        async readPageText() {
          const text = await window.webContents.executeJavaScript(READ_PAGE_TEXT_SCRIPT);
          return typeof text === "string" ? text.slice(0, MAX_PAGE_TEXT) : "";
        },
        evaluate: (script) => window.webContents.executeJavaScript(script),
        on: (event, listener) => window.webContents.on(event, listener),
      };
    },
  });
}
