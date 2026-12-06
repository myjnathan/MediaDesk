import type { PlatformId } from "../adapters/platforms.ts";
import { ADAPTER_USER_AGENT } from "../adapters/base-adapter.ts";
import { getPlatformAdapter } from "../adapters/index.ts";
import {
  HumanActionRequiredError,
  SessionNotReadyError,
  detectChallenge,
  extractSessionTokens,
  renderCookieHeader,
  sessionPartition,
  type ChallengeKind,
  type ChallengeSignal,
  type SessionContext,
  type SessionPhase,
  type SessionStatusView,
} from "../adapters/session-protocol.ts";

export type {
  ChallengeKind,
  ChallengeSignal,
  SessionContext,
  SessionPhase,
  SessionStatusView,
};

export interface SessionWindow {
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

const MAX_PAGE_TEXT = 4000;
const DEFAULT_PAGE_CONTEXT_TIMEOUT_MS = 20000;

function withTimeout<T>(run: () => Promise<T>, timeoutMs: number): Promise<T> {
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

function cookieAllowed(domain: string, allowed: readonly string[]): boolean {
  const normalized = domain.toLowerCase();
  return allowed.some((entry) => {
    const candidate = entry.toLowerCase();
    return normalized === candidate || normalized.endsWith(candidate);
  });
}

export class SessionCaptureManager {
  readonly #options: SessionCaptureOptions;
  readonly #now: () => Date;
  readonly #windows = new Map<PlatformId, SessionWindow>();
  readonly #statuses = new Map<PlatformId, SessionStatusView>();
  readonly #listeners = new Set<(view: SessionStatusView) => void>();

  constructor(options: SessionCaptureOptions) {
    this.#options = options;
    this.#now = options.now ?? (() => new Date());
  }

  #view(
    platform: PlatformId,
    state: SessionPhase,
    challenge: SessionStatusView["challenge"],
  ): SessionStatusView {
    return {
      platform,
      partition: sessionPartition(platform),
      state,
      challenge,
      updatedAt: this.#now().toISOString(),
    };
  }

  #publish(view: SessionStatusView): SessionStatusView {
    this.#statuses.set(view.platform, view);
    for (const listener of this.#listeners) listener(view);
    return view;
  }

  #domains(platform: PlatformId): string[] {
    return [...getPlatformAdapter(platform).definition.cookieDomains];
  }

  async start(
    platform: PlatformId,
    startOptions: { force?: boolean } = {},
  ): Promise<SessionStatusView> {
    const existing = this.#statuses.get(platform);
    if (existing && existing.state !== "closed" && existing.state !== "error") {
      if (!startOptions.force) return existing;
      const live = this.#windows.get(platform);
      if (live && !live.isDestroyed()) {
        live.show();
        live.focus();
        return this.#publish(this.#view(platform, existing.state, existing.challenge));
      }
    }

    const adapter = getPlatformAdapter(platform);
    const partition = sessionPartition(platform);
    const options: SessionWindowOptions = {
      platform,
      url: adapter.definition.loginUrl,
      partition,
      userAgent: ADAPTER_USER_AGENT,
      cookieDomains: [...adapter.definition.cookieDomains],
      width: 1024,
      height: 720,
      show: true,
      webPreferences: {
        partition,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    };

    const window = this.#options.createWindow(options);
    this.#windows.set(platform, window);
    this.#publish(this.#view(platform, "opening", null));
    window.show();
    window.focus();

    const evaluate = () => {
      void this.refresh(platform).catch(() => {
        this.#publish(this.#view(platform, "error", null));
      });
    };
    window.on("did-navigate", evaluate);
    window.on("did-finish-load", evaluate);
    window.on("closed", () => {
      this.#windows.delete(platform);
      this.#publish(this.#view(platform, "closed", null));
    });

    try {
      await window.loadURL(options.url);
    } catch {
      return this.#publish(this.#view(platform, "error", null));
    }
    return this.#publish(this.#view(platform, "awaiting_user", null));
  }

  async refresh(platform: PlatformId): Promise<SessionStatusView> {
    const window = this.#windows.get(platform);
    if (!window || window.isDestroyed()) return this.status(platform);

    const domains = this.#domains(platform);
    const [bodyText, rawCookies] = await Promise.all([
      window.readPageText(),
      this.#options.provider.getCookies(sessionPartition(platform), domains),
    ]);
    const cookies = rawCookies.filter((cookie) => cookieAllowed(cookie.domain, domains));
    const challenge = detectChallenge({
      platform,
      url: window.currentUrl(),
      title: window.pageTitle(),
      bodyText: bodyText.slice(0, MAX_PAGE_TEXT),
    });

    if (challenge && challenge.reason === "human_verification") {
      window.show();
      window.focus();
      return this.#publish(
        this.#view(platform, "human_action_required", {
          kind: challenge.kind,
          reason: challenge.reason,
        }),
      );
    }
    if (challenge) {
      return this.#publish(
        this.#view(platform, "awaiting_user", {
          kind: challenge.kind,
          reason: challenge.reason,
        }),
      );
    }
    if (cookies.length > 0) {
      return this.#publish(this.#view(platform, "authenticated", null));
    }
    return this.#publish(this.#view(platform, "awaiting_user", null));
  }

  status(platform: PlatformId): SessionStatusView {
    return this.#statuses.get(platform) ?? this.#view(platform, "idle", null);
  }

  async getContext(platform: PlatformId): Promise<SessionContext> {
    const view = this.status(platform);
    if (view.state === "human_action_required") {
      throw new HumanActionRequiredError(platform, view.challenge?.kind ?? "unknown");
    }
    if (view.state !== "authenticated") {
      throw new SessionNotReadyError(platform);
    }

    const partition = sessionPartition(platform);
    const domains = this.#domains(platform);
    const [rawCookies, userAgent] = await Promise.all([
      this.#options.provider.getCookies(partition, domains),
      this.#options.provider.getUserAgent(partition),
    ]);
    const cookies = rawCookies.filter((cookie) => cookieAllowed(cookie.domain, domains));
    if (cookies.length === 0) {
      throw new SessionNotReadyError(platform);
    }

    const window = this.#windows.get(platform);
    const tokens = extractSessionTokens(platform, {
      cookies,
      url: window?.currentUrl(),
    });
    const context: SessionContext = {
      platform,
      partition,
      cookieHeader: renderCookieHeader(cookies),
      userAgent,
      capturedAt: this.#now().toISOString(),
    };
    if (tokens.csrfToken) context.csrfToken = tokens.csrfToken;
    if (tokens.urlToken) context.urlToken = tokens.urlToken;
    return context;
  }

  async evaluateInPage(
    platform: PlatformId,
    targetUrl: string,
    script: string,
    options: { keepOpen?: boolean; timeoutMs?: number } = {},
  ): Promise<unknown> {
    const adapter = getPlatformAdapter(platform);
    let origin: string;
    try {
      origin = new URL(targetUrl).origin;
    } catch {
      throw new PageContextError("origin_not_allowed");
    }
    if (origin !== adapter.definition.pageOrigin) {
      throw new PageContextError("origin_not_allowed");
    }

    const view = this.status(platform);
    if (view.state === "human_action_required") {
      throw new HumanActionRequiredError(platform, view.challenge?.kind ?? "unknown");
    }
    if (view.state !== "authenticated") {
      throw new SessionNotReadyError(platform);
    }

    const partition = sessionPartition(platform);
    const existing = this.#windows.get(platform);
    const reusable = existing && !existing.isDestroyed();
    const window: SessionWindow = reusable
      ? existing
      : this.#options.createWindow({
          platform,
          url: targetUrl,
          partition,
          userAgent: ADAPTER_USER_AGENT,
          cookieDomains: [...adapter.definition.cookieDomains],
          width: 1024,
          height: 720,
          show: false,
          webPreferences: {
            partition,
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
          },
        });
    const temporary = !reusable;
    let keepWindowOpen = Boolean(options.keepOpen);

    try {
      return await withTimeout(async () => {
        await window.loadURL(targetUrl);
        const bodyText = await window.readPageText();
        const challenge = detectChallenge({
          platform,
          url: window.currentUrl() || targetUrl,
          title: window.pageTitle(),
          bodyText: bodyText.slice(0, MAX_PAGE_TEXT),
        });
        if (challenge) {
          keepWindowOpen = true;
          window.show();
          window.focus();
          this.#publish(
            this.#view(platform, "human_action_required", {
              kind: challenge.kind,
              reason: challenge.reason,
            }),
          );
          throw new HumanActionRequiredError(platform, challenge.kind);
        }
        return window.evaluate(script);
      }, options.timeoutMs ?? DEFAULT_PAGE_CONTEXT_TIMEOUT_MS);
    } catch (error) {
      if (
        error instanceof HumanActionRequiredError ||
        error instanceof SessionNotReadyError ||
        error instanceof PageContextError
      ) {
        throw error;
      }
      throw new PageContextError("script_failed");
    } finally {
      if (temporary && !keepWindowOpen) window.close();
    }
  }

  async close(platform: PlatformId): Promise<void> {
    const window = this.#windows.get(platform);
    if (window && !window.isDestroyed()) window.close();
    this.#windows.delete(platform);
    this.#publish(this.#view(platform, "closed", null));
  }

  on(
    event: "status",
    listener: (view: SessionStatusView) => void,
  ): () => void {
    void event;
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }
}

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
