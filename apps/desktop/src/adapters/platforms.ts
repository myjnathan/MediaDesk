export type PlatformId = "xiaohongshu" | "x";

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
  { id: "xiaohongshu", displayName: "小红书", loginMode: "browser-qr" },
  { id: "x", displayName: "X", loginMode: "oauth-or-cookie" },
];
