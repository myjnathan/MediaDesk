import type { PlatformId } from "../adapters/platforms.ts";

export type {
  ChallengeKind,
  ChallengeSignal,
  SessionContext,
  SessionPhase,
  SessionStatusView,
} from "../adapters/session-protocol.ts";

export interface SessionWindow {
  clickDraftOnly?():Promise<boolean>;
  loadURL(url: string): Promise<void>;
  show(): void;
  focus(): void;
  close(): void;
  isDestroyed(): boolean;
  currentUrl(): string;
  pageTitle(): string;
  readPageText(): Promise<string>;
  evaluate(script: string): Promise<unknown>;
  on(event: "did-navigate" | "did-finish-load" | "closed", listener: () => void): void;
}

export type PageContextErrorCode = "origin_not_allowed" | "timeout" | "script_failed";

export class PageContextError extends Error {
  readonly code: PageContextErrorCode;

  constructor(code: PageContextErrorCode) {
    super(`PageContextError: ${code}`);
    this.name = "PageContextError";
    this.code = code;
  }
}

export interface SessionProvider {
  getCookies(
    partition: string,
    domains: readonly string[],
  ): Promise<Array<{ name: string; value: string; domain: string }>>;
  getUserAgent(partition: string): Promise<string>;
}

export interface SessionWindowOptions {
  platform: PlatformId;
  url: string;
  partition: string;
  userAgent: string;
  cookieDomains: string[];
  width: number;
  height: number;
  show: boolean;
  webPreferences: {
    partition: string;
    nodeIntegration: false;
    contextIsolation: true;
    sandbox: true;
  };
}

export interface SessionCaptureOptions {
  createWindow: (options: SessionWindowOptions) => SessionWindow;
  provider: SessionProvider;
  now?: () => Date;
}

export const MAX_PAGE_TEXT = 4000;
export const DEFAULT_PAGE_CONTEXT_TIMEOUT_MS = 20000;

export function withTimeout<T>(run: () => Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new PageContextError("timeout")), timeoutMs);
    run().then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function cookieAllowed(domain: string, allowed: readonly string[]): boolean {
  const normalized = domain.toLowerCase();
  return allowed.some((entry) => {
    const candidate = entry.toLowerCase();
    return normalized === candidate || normalized.endsWith(candidate);
  });
}
