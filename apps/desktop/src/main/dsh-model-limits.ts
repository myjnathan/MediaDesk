/**
 * Capacity adaptation from the bundled DSH DeepSeek catalog and LobsterAI's
 * dshProviderSync.ts / dshPlanDeepSeek.ts. These are model capabilities, not
 * desired answer lengths; hard-coding 4K/8K truncated reasoning before tool calls.
 */
export interface DshModelLimits {
  readonly contextWindow: number;
  readonly maxTokens: number;
  readonly source: "official-deepseek-catalog" | "dsh-pi-ai-default";
}

const DSH_PI_AI_DEFAULT_CONTEXT_WINDOW = 1_000_000;
const DSH_PI_AI_DEFAULT_MAX_TOKENS = 128_000;
const DSH_DEEPSEEK_CONTEXT_WINDOW = 1_048_576;
/** LobsterAI dshPlanDeepSeek.ts DSH_DEEPSEEK_DEFAULT_MAX_TOKENS, matching DSH's bundled DeepSeek adapter. */
export const DSH_DEEPSEEK_DEFAULT_MAX_TOKENS = 256_000;

// LobsterAI PLAN_DEEPSEEK_MODELS: IDs verified against the enabled upstream routes.
const OFFICIAL_DEEPSEEK_MODELS = new Set([
  "deepseek-flash",
  "deepseek-v4-pro",
  "deepseek-v4-flash",
  "deepseek-v4-flash-vision-exp",
]);

export function resolveDshModelLimits(model: string): DshModelLimits {
  if (OFFICIAL_DEEPSEEK_MODELS.has(model)) {
    return Object.freeze({
      contextWindow: DSH_DEEPSEEK_CONTEXT_WINDOW,
      maxTokens: DSH_DEEPSEEK_DEFAULT_MAX_TOKENS,
      source: "official-deepseek-catalog",
    });
  }
  return Object.freeze({
    contextWindow: DSH_PI_AI_DEFAULT_CONTEXT_WINDOW,
    maxTokens: DSH_PI_AI_DEFAULT_MAX_TOKENS,
    source: "dsh-pi-ai-default",
  });
}
