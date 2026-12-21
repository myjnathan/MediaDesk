import { CalendarDays, FolderOpen, PenLine, Library } from "lucide-react";
import type { TabId } from "./app-state.ts";

export interface TabDefinition {
  id: TabId;
  label: string;
  hint: string;
  icon: typeof Library;
}

export const TAB_DEFINITIONS: readonly TabDefinition[] = [
  { id: "workshop", label: "创作", hint: "从想法到成品", icon: PenLine },
  { id: "sources", label: "资料", hint: "创作前可用的依据", icon: FolderOpen },
  { id: "today", label: "作品", hint: "找回作品、素材和灵感", icon: Library },
  { id: "schedule", label: "任务", hint: "运行中的工作与提醒", icon: CalendarDays },
];
