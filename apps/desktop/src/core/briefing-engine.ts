/** Shared LLM error/type contract only. Story and agent tool loops belong to the official DSH runtime. */
export {
  BriefingConfigError,
  BriefingUpstreamError,
  MissingApiKeyError,
} from "../../../../packages/core/src/agent/llm-contract.ts";
export type {
  BriefingByokConfig,
  BriefingUpstreamDetail,
  BriefingUpstreamReason,
  LlmChatMessage,
  LlmClient,
} from "../../../../packages/core/src/agent/llm-contract.ts";
