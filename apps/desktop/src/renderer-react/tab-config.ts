import { CalendarDays, PenLine, Sun, Users } from "lucide-react";
import type { TabId } from "./app-state.ts";

export interface TabDefinition {
  id: TabId;
  label: string;
  hint: string;
  icon: typeof Sun;
}

export const TAB_DEFINITIONS: readonly TabDefinition[] = [
  { id: "today", label: "今日", hint: "创作简报与内容概览", icon: Sun },
  { id: "workshop", label: "工坊", hint: "对话改稿与排版导出", icon: PenLine },
  { id: "schedule", label: "排期", hint: "草稿箱推送与发布计划", icon: CalendarDays },
  { id: "accounts", label: "账号", hint: "平台会话与 BYOK 配置", icon: Users },
];
