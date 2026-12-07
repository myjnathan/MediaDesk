import { createPiLlmClient } from "../../../../packages/core/src/agent/pi-llm-client.ts";
import type { LlmClient } from "../core/briefing-engine.ts";
import {
  probeLlmConnection,
  type LlmProbeConfig,
  type LlmProbeOptions,
  type LlmProbeResult,
} from "../core/llm-connection.ts";

export interface LlmWiring {
  llmClient: LlmClient;
  probeLlm: (config: LlmProbeConfig, options?: LlmProbeOptions) => Promise<LlmProbeResult>;
}

/**
 * Default BYOK transport: every completion and connection probe goes through
 * @mariozechner/pi-ai. Tests may still inject their own LlmClient.
 */
export function createLlmWiring(client?: LlmClient): LlmWiring {
  const llmClient = client ?? createPiLlmClient();
  return {
    llmClient,
    probeLlm: (config, options) => probeLlmConnection(config, { ...options, client: llmClient }),
  };
}
