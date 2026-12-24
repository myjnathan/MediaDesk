export type WorkbenchPhase = "idle" | "loading" | "ready" | "error";
export interface WorkbenchPresentation {
  readonly phase: WorkbenchPhase;
  readonly message: string;
  readonly canRetry: boolean;
  readonly visible: boolean;
}
export interface WorkbenchStatusModel {
  readonly state: WorkbenchPhase;
  readonly title: string;
  readonly message: string;
  readonly role: "status" | "alert" | null;
  readonly busy: boolean;
  readonly retryLabel: string | null;
  readonly icon: "loader" | "error" | "none";
}

/** Pure renderer-facing status projection. Retry is only an explicit user action. */
export function workbenchStatusModel(presentation: WorkbenchPresentation, retrying = false): WorkbenchStatusModel {
  if (presentation.phase === "ready") return Object.freeze({ state: "ready", title: "", message: "", role: null, busy: false, retryLabel: null, icon: "none" });
  if (presentation.phase === "error") return Object.freeze({
    state: "error", title: retrying ? "正在重新连接官方工作台" : "官方工作台暂时不可用", message: presentation.message,
    role: "alert", busy: retrying, retryLabel: presentation.canRetry ? (retrying ? "正在重试…" : "重试官方工作台") : null,
    icon: retrying ? "loader" : "error",
  });
  if (presentation.phase === "loading") return Object.freeze({
    state: "loading", title: "正在加载官方创作工作台", message: presentation.message, role: "status", busy: true, retryLabel: null, icon: "loader",
  });
  return Object.freeze({ state: "idle", title: "官方创作工作台待启动", message: "打开创作工作区后将在这里显示官方页面。", role: "status", busy: false, retryLabel: null, icon: "none" });
}
