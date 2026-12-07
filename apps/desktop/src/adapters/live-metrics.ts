import type { AccountMetricSnapshot, PlatformId } from "./platforms.ts";
import {
  AdapterParseError,
  parseMappedFixture,
  type FixtureMapping,
} from "./base-adapter.ts";
import type { SessionContext } from "./session-protocol.ts";

export type LiveMetricsPlatform =
  | "x"
  | "douyin"
  | "xiaohongshu"
  | "wechat-mp"
  | "wechat-channels"
  | "woshipm"
  | "sspai"
  | "uisdc";

export interface MetricsRequest {
  url: string;
  init: RequestInit;
}

interface LiveEndpoint {
  url: string;
  mapping: FixtureMapping;
}

export const LIVE_ENDPOINTS: Readonly<Record<LiveMetricsPlatform, LiveEndpoint>> = {
  x: {
    url: "https://api.x.com/2/users/me",
    mapping: {
      accountName: "data.name",
      followers: "data.public_metrics.followers_count",
      viewsLast7d: "stats.impressions_7d",
    },
  },
  douyin: {
    url: "https://creator.douyin.com/creator-micro/data/overview",
    mapping: {
      accountName: "user.nickname",
      followers: "stats.follower_count",
      viewsLast7d: "metrics.play_count_7d",
    },
  },
  xiaohongshu: {
    url: "https://creator.xiaohongshu.com/api/creator/data/overview",
    mapping: {
      accountName: "data.nickname",
      followers: "data.fans",
      viewsLast7d: "data.weekly_views",
    },
  },
  "wechat-mp": {
    url: "https://mp.weixin.qq.com/misc/useranalysis",
    mapping: {
      accountName: "account.nick_name",
      followers: "stat.total_followers",
      viewsLast7d: "stat.weekly_reads",
    },
  },
  "wechat-channels": {
    url: "https://channels.weixin.qq.com/platform/data/overview",
    mapping: {
      accountName: "finder.nickname",
      followers: "stat.followers",
      viewsLast7d: "stat.plays_7d",
    },
  },
  woshipm: {
    url: "https://www.woshipm.com/api/creator/profile",
    mapping: {
      accountName: "author.name",
      followers: "fans",
      viewsLast7d: "article_views_7d",
    },
  },
  sspai: {
    url: "https://sspai.com/api/v1/user/me",
    mapping: {
      accountName: "user.nickname",
      followers: "followers",
      viewsLast7d: "matrix.views_7d",
    },
  },
  uisdc: {
    url: "https://www.uisdc.com/api/creator/member",
    mapping: {
      accountName: "member.name",
      followers: "followers",
      viewsLast7d: "works.views_7d",
    },
  },
};

export function isLiveMetricsPlatform(value: unknown): value is LiveMetricsPlatform {
  return typeof value === "string" && value in LIVE_ENDPOINTS;
}

function withUrlToken(url: string, token: string | undefined): string {
  if (!token) return url;
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}token=${encodeURIComponent(token)}`;
}

export function buildMetricsRequest(
  platform: LiveMetricsPlatform,
  session: SessionContext,
): MetricsRequest {
  const endpoint = LIVE_ENDPOINTS[platform];
  const headers: Record<string, string> = {
    Cookie: session.cookieHeader,
    "User-Agent": session.userAgent,
  };
  if (platform === "x") {
    if (session.csrfToken) headers["X-CSRF-Token"] = session.csrfToken;
    if (session.bearerToken) headers.Authorization = `Bearer ${session.bearerToken}`;
  }
  return {
    url: platform === "wechat-mp" ? withUrlToken(endpoint.url, session.urlToken) : endpoint.url,
    init: { method: "GET", headers },
  };
}

const WECHAT_HTML_FIELDS: ReadonlyArray<{
  fieldPath: string;
  pattern: RegExp;
}> = [
  { fieldPath: "account.nick_name", pattern: /id=["']nick_name["'][^>]*>([^<]+)</i },
  { fieldPath: "stat.total_followers", pattern: /id=["']total_followers["'][^>]*>(\d+)</i },
  { fieldPath: "stat.weekly_reads", pattern: /id=["']weekly_reads["'][^>]*>(\d+)</i },
];

function countFromHtml(
  platform: PlatformId,
  html: string,
  fieldPath: string,
  pattern: RegExp,
): number {
  const match = pattern.exec(html);
  if (!match) throw new AdapterParseError(platform, fieldPath, "missing field");
  const value = Number(match[1]);
  if (!Number.isInteger(value) || value < 0) {
    throw new AdapterParseError(platform, fieldPath, "expected non-negative integer");
  }
  return value;
}

function parseWechatHtml(
  platform: PlatformId,
  html: string,
  capturedAt: string,
): AccountMetricSnapshot {
  const namePattern = WECHAT_HTML_FIELDS[0]!.pattern;
  const nameMatch = namePattern.exec(html);
  if (!nameMatch || nameMatch[1]!.trim().length === 0) {
    throw new AdapterParseError(platform, "account.nick_name", "missing field");
  }
  return {
    platform,
    accountName: nameMatch[1]!.trim(),
    followers: countFromHtml(platform, html, "stat.total_followers", WECHAT_HTML_FIELDS[1]!.pattern),
    viewsLast7d: countFromHtml(platform, html, "stat.weekly_reads", WECHAT_HTML_FIELDS[2]!.pattern),
    syncedAt: capturedAt,
  };
}

export function parseLiveMetrics(
  platform: LiveMetricsPlatform,
  payload: string,
  contentType: string,
  capturedAt: string,
): AccountMetricSnapshot {
  const endpoint = LIVE_ENDPOINTS[platform];
  if (platform === "wechat-mp" && /html/i.test(contentType)) {
    return parseWechatHtml(platform, payload, capturedAt);
  }
  return parseMappedFixture(platform, payload, capturedAt, endpoint.mapping);
}
