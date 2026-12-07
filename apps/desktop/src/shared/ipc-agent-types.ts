import type { StudioDiffProposal } from "./ipc-studio-types.ts";

export type AgentTraceStatus = "ok" | "error";

export interface AgentToolTrace {
  toolCallId: string;
  toolName: string;
  status: AgentTraceStatus;
  summary: string;
}

export type AgentStopReason = "stop" | "length" | "toolUse" | "error" | "aborted" | "none";

export interface AgentPromptRequest {
  sessionId?: string;
  message: string;
}

export interface AgentPromptResponse {
  sessionId: string;
  reply: string;
  stopReason: AgentStopReason;
  trace: AgentToolTrace[];
  diff?: StudioDiffProposal;
  errorMessage?: string;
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
