import type { Drawer } from "../state/app-types.ts";

export interface FinderSetting {
  id: string;
  label: string;
  detail: string;
  keywords: string;
  drawer: Drawer;
}

const FINDER_SETTINGS: readonly FinderSetting[] = [
  { id: "ai", label: "模型 API 接入", detail: "供应商、密钥脱敏与连接测试", keywords: "api key 模型 密钥 llm", drawer: "api" },
  { id: "accounts", label: "平台账号与登录", detail: "平台会话、登录窗口与刷新", keywords: "账号 登录 会话 小红书 x", drawer: "accounts" },
  {
    id: "tools",
    label: "工具中心（Skills / MCP）",
    detail: "联网检索、技能开关、MCP 服务器、Computer Use",
    keywords: "联网检索 搜索 搜索密钥 search api key skills mcp 工具 技能 扩展",
    drawer: "tools",
  },
  { id: "background", label: "后台运行与主动性", detail: "关窗继续后台 vs 完全退出", keywords: "后台 委托 排期 窗口 运行", drawer: "background" },
  { id: "appearance", label: "外观", detail: "伙伴名称、形象与头像大小", keywords: "伙伴 皮肤 头像 大小 外观", drawer: "appearance" },
  { id: "avatar", label: "个人信息与它了解的我", detail: "身份切换、记忆与待我处理", keywords: "身份 记忆 个人信息 待我处理", drawer: "avatar" },
];

export function matchFinderSettings(query: string): FinderSetting[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return FINDER_SETTINGS.filter((item) =>
    `${item.label} ${item.detail} ${item.keywords}`.toLowerCase().includes(needle),
  );
}
