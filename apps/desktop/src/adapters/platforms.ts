export type PlatformId =
  | "douyin"
  | "xiaohongshu"
  | "wechat-mp"
  | "wechat-channels"
  | "woshipm"
  | "sspai"
  | "uisdc"
  | "x";

export interface PlatformDescriptor {
  id: PlatformId;
  displayName: string;
  loginMode: "browser-qr" | "oauth-or-cookie";
}

export interface AccountMetricSnapshot {
  platform: PlatformId;
  accountName: string;
  followers: number;
  viewsLast7d: number;
  syncedAt: string;
}

export interface PlatformAdapter {
  readonly descriptor: PlatformDescriptor;
  fetchMetrics(sessionCookie: string): Promise<AccountMetricSnapshot>;
}

export const SUPPORTED_PLATFORMS: readonly PlatformDescriptor[] = [
  { id: "douyin", displayName: "抖音", loginMode: "browser-qr" },
  { id: "xiaohongshu", displayName: "小红书", loginMode: "browser-qr" },
  { id: "wechat-mp", displayName: "微信公众号", loginMode: "browser-qr" },
  { id: "wechat-channels", displayName: "微信视频号", loginMode: "browser-qr" },
  { id: "woshipm", displayName: "人人都是产品经理", loginMode: "browser-qr" },
  { id: "sspai", displayName: "少数派", loginMode: "browser-qr" },
  { id: "uisdc", displayName: "优设", loginMode: "browser-qr" },
  { id: "x", displayName: "X", loginMode: "oauth-or-cookie" },
];
