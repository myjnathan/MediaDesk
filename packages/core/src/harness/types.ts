import type { HarnessSandboxPolicy, ResolvedSandboxPolicy } from "./sandbox-policy.ts";

export type HarnessSessionStatus = "running" | "paused" | "blocked" | "completed" | "cancelled";
export type HarnessStepStatus = "queued" | "running" | "completed" | "failed" | "unknown";
export type HarnessEventType =
  | "session.created"
  | "step.started"
  | "step.completed"
  | "step.failed"
  | "step.unknown"
  | "step.requeued"
  | "session.paused"
  | "session.resumed"
  | "session.cancelled";

export interface HarnessStepDefinition {
  id: string;
  title: string;
  action: string;
  input?: unknown;
  timeoutMs?: number;
}

export interface HarnessSessionInput {
  id: string;
  goal: string;
  accountId?: string | null;
  steps: HarnessStepDefinition[];
  sandbox: HarnessSandboxPolicy;
  createdAt?: string;
}

export interface HarnessEventInput {
  type: HarnessEventType;
  stepId?: string;
  operationId?: string;
  data?: Record<string, unknown>;
}

export interface HarnessEvent extends HarnessEventInput {
  seq: number;
  at: string;
}

export interface HarnessStepError {
  code: string;
  message: string;
  unknown: boolean;
}

export interface HarnessStepState extends HarnessStepDefinition {
  status: HarnessStepStatus;
  attempts: number;
  operationId?: string;
  result?: unknown;
  error?: HarnessStepError;
  startedAt?: string;
  completedAt?: string;
}

export interface HarnessSnapshot {
  version: 1;
  id: string;
  goal: string;
  accountId: string | null;
  createdAt: string;
  updatedAt: string;
  sandbox: ResolvedSandboxPolicy;
  status: HarnessSessionStatus;
  steps: HarnessStepState[];
}

export class HarnessError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "HarnessError";
    this.code = code;
  }
}

export class HarnessWorkerError extends HarnessError {
  readonly unknownOutcome: boolean;

  constructor(code: string, message: string, unknownOutcome = true) {
    super(code, message);
    this.name = "HarnessWorkerError";
    this.unknownOutcome = unknownOutcome;
  }
}
