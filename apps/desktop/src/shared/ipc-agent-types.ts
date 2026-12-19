import type {
  AgentAttachment,
  AgentImageAttachment,
  AgentImageSource,
  AgentStoryboardAttachment,
  AgentStoryboardSlide,
  AgentVideoAspectId,
} from "../../../../packages/core/src/agent/multimodal-tools.ts";
import type { StudioDiffProposal } from "./ipc-studio-types.ts";

export type {
  AgentAttachment,
  AgentImageAttachment,
  AgentImageSource,
  AgentStoryboardAttachment,
  AgentStoryboardSlide,
  AgentVideoAspectId,
};

export type AgentTraceStatus = "ok" | "error";

export interface AgentToolTrace {
  toolCallId: string;
  toolName: string;
  status: AgentTraceStatus;
  summary: string;
}

export type AgentStopReason = "stop" | "length" | "toolUse" | "error" | "aborted" | "none";

export interface AgentPromptContext {
  activeTab?: string;
  selectedDraftId?: string | null;
  targetPlatform?: string | null;
}

export interface AgentPromptRequest {
  sessionId?: string;
  message: string;
  context?: AgentPromptContext;
}

export interface AgentPromptResponse {
  sessionId: string;
  reply: string;
  reasoning?: string;
  stopReason: AgentStopReason;
  trace: AgentToolTrace[];
  diff?: StudioDiffProposal;
  mutated?: boolean;
  errorMessage?: string;
  attachments?: AgentAttachment[];
}

export interface AgentAbortRequest {
  sessionId?: string;
}

export interface AgentAbortResponse {
  sessionId: string;
  aborted: boolean;
}

export interface AgentResetRequest {
  sessionId?: string;
}

export interface AgentResetResponse {
  sessionId: string;
}

export const PI_AGENT_UI_SESSION_ID = "workshop-chat";

/** Live Pi Agent progress pushed to the renderer (streaming text, tool calls). */
export type AgentProgressKind = "stream" | "tool";

export interface AgentProgressEvent {
  sessionId: string;
  kind: AgentProgressKind;
  toolName?: string;
  delta?: string;
}

export const AGENT_PROGRESS_CHANNEL = "agent:progress";

const IPC_EVENT_CHANNELS = [AGENT_PROGRESS_CHANNEL] as const;

export type IpcEventChannel = (typeof IPC_EVENT_CHANNELS)[number];

export function isIpcEventChannel(value: unknown): value is IpcEventChannel {
  return (
    typeof value === "string" &&
    (IPC_EVENT_CHANNELS as readonly string[]).includes(value)
  );
}

export function isAgentProgressEvent(value: unknown): value is AgentProgressEvent {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.sessionId === "string" &&
    (candidate.kind === "stream" || candidate.kind === "tool")
  );
}
