export type DshChatPhase = "stopped" | "starting" | "ready" | "running" | "failed" | "exited";

export interface DshChatMessage {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text: string;
}

export type DshDelegateActionKind = "delegate.pause" | "delegate.resume" | "delegate.revoke";
export type DshActionKind = DshDelegateActionKind | "delegate.create" | "task.cancel" | "work.reorder" | "work.approve" | "work.edit";

export interface DshPendingConfirmation {
  readonly actionId: string;
  readonly kind: DshActionKind;
  readonly title: string;
  readonly summary: string;
  readonly expiresAt: string;
}

export interface DshChatSnapshot {
  readonly phase: DshChatPhase;
  readonly sessionId: string;
  readonly messages: readonly DshChatMessage[];
  readonly error: string | null;
  readonly activity: string | null;
  readonly confirmation: DshPendingConfirmation | null;
}

export interface DshChatStatus {
  readonly available: boolean;
  readonly snapshot: DshChatSnapshot | null;
}
