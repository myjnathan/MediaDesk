export type SessionPhase =
  | "idle"
  | "opening"
  | "awaiting_user"
  | "human_action_required"
  | "authenticated"
  | "expired"
  | "closed"
  | "error";

export interface SessionStatus {
  platform: string;
  partition: string;
  state: SessionPhase;
  challenge: { kind: string; reason: string } | null;
  updatedAt: string;
}

export const SESSION_PHASE_LABELS: Record<SessionPhase, string> = {
  idle: "未登录",
  opening: "正在打开",
  awaiting_user: "等待本人登录",
  human_action_required: "需要人工验证",
  authenticated: "已登录",
  expired: "会话已过期",
  closed: "窗口已关闭",
  error: "会话异常",
};

export function sessionPhaseLabel(state: string): string {
  return SESSION_PHASE_LABELS[state as SessionPhase] ?? state;
}
