import type { WorkspaceMode } from "./studio-store.ts";

export interface ShortcutContext {
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  tagName: string;
  isContentEditable: boolean;
  dialogOpen: boolean;
}

export function modeForKey(key: string, ctx: ShortcutContext): WorkspaceMode | null {
  if (ctx.metaKey || ctx.ctrlKey || ctx.altKey || ctx.dialogOpen || ctx.isContentEditable) {
    return null;
  }
  const tag = ctx.tagName.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return null;
  if (key === "1") return "A";
  if (key === "2") return "B";
  if (key === "3") return "C";
  return null;
}
