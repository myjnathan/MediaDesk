import {saveXhsDraft} from "./xhs-draft.ts";
import type {prepare} from "./story-delivery.ts";
import {XHS_PUBLISH_URL} from "../adapters/xiaohongshu-driver.ts";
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
  type SessionContext,
  type SessionPhase,
  type SessionStatusView,
} from "../adapters/session-protocol.ts";
import {
  DEFAULT_PAGE_CONTEXT_TIMEOUT_MS,
  MAX_PAGE_TEXT,
  PageContextError,
  cookieAllowed,
  withTimeout,
  type SessionCaptureOptions,
  type SessionWindow,
  type SessionWindowOptions,
} from "./session-types.ts";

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

  async sendDraft(folder:string,work:Awaited<ReturnType<typeof prepare>>,format:"images"|"video"|"voice"){
    return saveXhsDraft(async url=>{
      const platform="xiaohongshu",partition=sessionPartition(platform);
      const win=this.#options.createWindow({platform,partition,url,userAgent:ADAPTER_USER_AGENT,
        cookieDomains:this.#domains(platform),width:1180,height:820,show:true,
        webPreferences:{partition,nodeIntegration:false,contextIsolation:true,sandbox:true}});
      await win.loadURL(url);win.show();win.focus();
      return win;
    },folder,work,format);
  }

  #editor?:SessionWindow;
  async openXhsEditor(){
    // A separate window shares the account partition without navigating away from an unfinished draft.
    if(this.#editor&&!this.#editor.isDestroyed()){
      this.#editor.show();this.#editor.focus();return;
    }
    const platform="xiaohongshu";
    const partition=sessionPartition(platform);
    const window=this.#options.createWindow({
      platform,partition,url:XHS_PUBLISH_URL,userAgent:ADAPTER_USER_AGENT,cookieDomains:this.#domains(platform),
      width:1180,height:820,show:true,
      webPreferences:{partition,nodeIntegration:false,contextIsolation:true,sandbox:true},
    });
    this.#editor=window;
    window.on("closed",()=>{if(this.#editor===window)this.#editor=undefined});
    try{await window.loadURL(XHS_PUBLISH_URL);window.show();window.focus()}
    catch(error){if(!window.isDestroyed())window.close();throw error}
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
