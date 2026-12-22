export interface PlatformOption {
  id: string;
  name: string;
}

export const PLATFORM_OPTIONS: readonly PlatformOption[] = [
  { id: "douyin", name: "抖音" },
  { id: "xiaohongshu", name: "小红书" },
  { id: "wechat-mp", name: "微信公众号" },
  { id: "wechat-channels", name: "微信视频号" },
  { id: "woshipm", name: "人人都是产品经理" },
  { id: "sspai", name: "少数派" },
  { id: "uisdc", name: "优设" },
  { id: "x", name: "X" },
];

export const DRAFT_PLATFORM_OPTIONS: readonly PlatformOption[] = [
  { id: "xiaohongshu", name: "小红书" },
  { id: "x", name: "X" },
  { id: "wechat-mp", name: "微信公众号" },
  { id: "douyin", name: "抖音" },
  { id: "wechat-channels", name: "微信视频号" },
  { id: "sspai", name: "少数派" },
  { id: "woshipm", name: "人人都是产品经理" },
  { id: "uisdc", name: "优设" },
];

export function platformName(id: string): string {
  return PLATFORM_OPTIONS.find((item) => item.id === id)?.name ?? id;
}
