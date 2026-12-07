import type { PlatformId } from "./platforms.ts";

const SESSION_PARTITION_PREFIX = "persist:mediadesk-";

export const SESSION_COOKIE_DOMAINS: readonly string[] = [
  ".x.com",
  ".douyin.com",
  ".xiaohongshu.com",
  ".qq.com",
  ".weixin.qq.com",
  ".sspai.com",
  ".woshipm.com",
  ".uisdc.com",
];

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

export interface SessionCookie {
  name: string;
  value: string;
  domain: string;
}

export interface SessionContext {
  platform: PlatformId;
  partition: string;
  cookieHeader: string;
  userAgent: string;
  csrfToken?: string;
  urlToken?: string;
  // Only from verified session metadata; never guessed from a page or cookie.
  bearerToken?: string;
  draftEndpoint?: string;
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

export class SessionExpiredError extends Error {
  readonly platform: PlatformId;

  constructor(platform: PlatformId) {
    super(`SessionExpiredError: platform=${platform}`);
    this.name = "SessionExpiredError";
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

export function isSessionCookie(
  cookie: { domain?: unknown } | null | undefined,
): boolean {
  if (!cookie || typeof cookie.domain !== "string") return false;
  const domain = cookie.domain.toLowerCase();
  return SESSION_COOKIE_DOMAINS.some(
    (allowed) =>
      domain === allowed ||
      domain === allowed.slice(1) ||
      domain.endsWith(allowed),
  );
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
  urlToken?: string;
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
  if (platform === "wechat-mp" && typeof input.url === "string") {
    try {
      const token = new URL(input.url).searchParams.get("token");
      if (token) tokens.urlToken = token;
    } catch {
      return tokens;
    }
  }
  return tokens;
}
