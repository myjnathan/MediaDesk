export interface PlatformOption {
  id: string;
  name: string;
}

export const PLATFORM_OPTIONS: readonly PlatformOption[] = [
  { id: "xiaohongshu", name: "小红书" },
  { id: "x", name: "X" },
];

export const DRAFT_PLATFORM_OPTIONS: readonly PlatformOption[] = [
  { id: "xiaohongshu", name: "小红书" },
  { id: "x", name: "X" },
];

export function platformName(id: string): string {
  return PLATFORM_OPTIONS.find((item) => item.id === id)?.name ?? id;
}
