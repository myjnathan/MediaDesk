import type { PlatformId } from "../adapters/platforms.ts";

export const ADAPTER_USER_AGENT = "CreatorHubDesktop/0.1 (+https://creatorhub.local)";

export interface SessionPlatformDefinition {
  loginUrl: string;
  cookieDomains: readonly string[];
  pageOrigin: string;
}

export const SESSION_PLATFORMS: Record<PlatformId, SessionPlatformDefinition> = {
  xiaohongshu: {
    loginUrl: "https://creator.xiaohongshu.com/login",
    cookieDomains: [".xiaohongshu.com"],
    pageOrigin: "https://creator.xiaohongshu.com",
  },
  x: {
    loginUrl: "https://x.com/i/oauth2/authorize",
    cookieDomains: [".x.com"],
    pageOrigin: "https://x.com",
  },
};

const SESSION_PARTITION_PREFIX = "persist:mediadesk-";

export function sessionPartition(id: PlatformId): string {
  return `${SESSION_PARTITION_PREFIX}${id}`;
}

export type SessionPhase =
  | "idle"
  | "opening"
  | "awaiting_user"
  | "human_action_required"
  | "authenticated"
  | "expired"
  | "closed"
  | "error";

export type ChallengeKind = "qr_scan" | "captcha" | "slide" | "sms" | "identity" | "unknown";

export interface ChallengeSignal {
  kind: ChallengeKind;
  reason: "login_required" | "human_verification";
  evidence: string;
}

export interface SessionContext {
  platform: PlatformId;
  partition: string;
  cookieHeader: string;
  userAgent: string;
  csrfToken?: string;
  capturedAt: string;
}

export interface SessionStatusView {
  platform: PlatformId;
  partition: string;
  state: SessionPhase;
  challenge: { kind: ChallengeKind; reason: ChallengeSignal["reason"] } | null;
  updatedAt: string;
}

export class SessionNotReadyError extends Error {
  readonly platform: PlatformId;

  constructor(platform: PlatformId) {
    super(`SessionNotReadyError: platform=${platform}`);
    this.name = "SessionNotReadyError";
    this.platform = platform;
  }
}

export class HumanActionRequiredError extends Error {
  readonly platform: PlatformId;
  readonly kind: ChallengeKind;

  constructor(platform: PlatformId, kind: ChallengeKind = "unknown") {
    super(`HumanActionRequiredError: platform=${platform} kind=${kind}`);
    this.name = "HumanActionRequiredError";
    this.platform = platform;
    this.kind = kind;
  }
}

export function renderCookieHeader(
  cookies: ReadonlyArray<{ name: string; value: string }>,
): string {
  return [...cookies]
    .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join("; ");
}

interface ChallengeRule {
  kind: ChallengeKind;
  reason: ChallengeSignal["reason"];
  evidence: string;
  patterns: readonly RegExp[];
}

// Priority: captcha > slide > sms > identity > qr_scan.
const CHALLENGE_RULES: readonly ChallengeRule[] = [
  {
    kind: "captcha",
    reason: "human_verification",
    evidence: "captcha_keyword",
    patterns: [/captcha/i, /(?<!短信)验证码/, /人机验证/, /安全验证/, /异常验证/],
  },
  {
    kind: "slide",
    reason: "human_verification",
    evidence: "slide_keyword",
    patterns: [/滑块/, /拖动.*验证/, /slide\s*to/i, /jigsaw/i],
  },
  {
    kind: "sms",
    reason: "human_verification",
    evidence: "sms_keyword",
    patterns: [/短信验证/, /短信验证码/, /\bsms\b/i, /手机号验证/],
  },
  {
    kind: "identity",
    reason: "human_verification",
    evidence: "identity_keyword",
    patterns: [/身份验证/, /实名认证/, /身份证/, /identity\s*verif/i],
  },
  {
    kind: "qr_scan",
    reason: "login_required",
    evidence: "qr_keyword",
    patterns: [/扫码登录/, /扫一扫登录/, /二维码登录/, /scan\s*(?:the\s*)?qr/i, /qr\s*code/i],
  },
];

export function detectChallenge(input: {
  platform: PlatformId;
  url: string;
  title: string;
  bodyText: string;
}): ChallengeSignal | null {
  const haystack = `${input.url}\n${input.title}\n${input.bodyText}`;
  for (const rule of CHALLENGE_RULES) {
    if (rule.patterns.some((pattern) => pattern.test(haystack))) {
      return { kind: rule.kind, reason: rule.reason, evidence: rule.evidence };
    }
  }
  return null;
}

export interface SessionTokenInput {
  cookies: ReadonlyArray<{ name: string; value: string }>;
  url?: string;
}

export interface SessionTokens {
  csrfToken?: string;
}

export function extractSessionTokens(
  platform: PlatformId,
  input: SessionTokenInput,
): SessionTokens {
  const tokens: SessionTokens = {};
  if (platform === "x") {
    const csrf = input.cookies.find((cookie) => cookie.name === "ct0");
    if (csrf) tokens.csrfToken = csrf.value;
  }
  return tokens;
}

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
