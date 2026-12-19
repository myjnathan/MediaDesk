// Thin renderer bridge for the `creator:tools` IPC channel (keeps ipc-channels
// untouched for coordinator integration while staying strictly typed).

import type { CreatorState } from "../../../shared/creator-tools.ts";

export type CreatorToolsOp =
  | { op: "read" }
  | {
      op: "settings";
      memoryEnabled?: boolean;
      searchMode?: CreatorState["searchMode"];
      searchProvider?: CreatorState["searchProvider"];
      key?: string;
    }
  | { op: "toggle"; id: string; enabled: boolean }
  | { op: "import"; markdown: string }
  | { op: "remove"; id: string }
  | { op: "remember"; text: string; kind: "profile" | "note"; id?: string }
  | { op: "forget"; id: string };

interface CreatorToolsEnvelope {
  ok?: boolean;
  data?: CreatorState;
  error?: { code?: string; message?: string };
}

export async function invokeCreatorTools(payload: CreatorToolsOp): Promise<CreatorState> {
  const bridge = typeof window !== "undefined" ? window.creatorhub : undefined;
  if (!bridge || typeof bridge.invoke !== "function") {
    throw new Error("当前环境暂未连接桌面端扩展服务。");
  }
  const raw = (await bridge.invoke("creator:tools", payload)) as CreatorToolsEnvelope | null | undefined;
  if (!raw || raw.ok !== true || !raw.data) {
    const message = raw?.error?.message?.trim();
    throw new Error(message && message.length > 0 ? message : "扩展操作未能完成，请稍后重试。");
  }
  return raw.data;
}
