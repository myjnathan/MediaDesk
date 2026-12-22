export interface BriefingByokConfig {
  apiKey: string;
  model: string;
  baseUrl?: string;
  provider?: string;
  apiFormat?: "openai-completions" | "openai-responses" | "anthropic-messages" | "google-generative-ai";
  headers?: Record<string, string>;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface LlmChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LlmClient {
  complete(prompt: string, config: BriefingByokConfig): Promise<string>;
  completeChat?(messages: LlmChatMessage[], config: BriefingByokConfig): Promise<string>;
}

export class MissingApiKeyError extends Error {
  constructor() {
    super("MissingApiKeyError: apiKey is required for BYOK briefings");
    this.name = "MissingApiKeyError";
  }
}

export class BriefingConfigError extends Error {
  constructor(message = "model is required for BYOK briefings") {
    super(`BriefingConfigError: ${message}`);
    this.name = "BriefingConfigError";
  }
}

export type BriefingUpstreamReason = "network" | "timeout" | "http" | "malformed" | "empty";

export interface BriefingUpstreamDetail {
  provider?: string;
  providerMessage?: string;
  providerCode?: string;
}

export class BriefingUpstreamError extends Error {
  readonly status: number;
  readonly reason: BriefingUpstreamReason;
  readonly provider: string;
  readonly providerMessage?: string;
  readonly providerCode?: string;

  constructor(reason: BriefingUpstreamReason, status = 0, detail: BriefingUpstreamDetail = {}) {
    const suffix = status ? ` status=${status}` : "";
    const provider = detail.provider ?? "LLM";
    super(`BriefingUpstreamError: ${provider} ${reason}${suffix}`);
    this.name = "BriefingUpstreamError";
    this.status = status;
    this.reason = reason;
    this.provider = provider;
    this.providerMessage = detail.providerMessage;
    this.providerCode = detail.providerCode;
  }
}
