import { CalendarDays, PenLine, Library } from "lucide-react";
import type { TabId } from "./app-state.ts";

export interface TabDefinition {
  id: TabId;
  label: string;
  hint: string;
  icon: typeof Library;
}

export const TAB_DEFINITIONS: readonly TabDefinition[] = [
  { id: "workshop", label: "创作", hint: "从想法到成品", icon: PenLine },
  { id: "today", label: "作品库", hint: "找回作品、素材和灵感", icon: Library },
  { id: "schedule", label: "排期", hint: "草稿箱推送与发布计划", icon: CalendarDays },
];
