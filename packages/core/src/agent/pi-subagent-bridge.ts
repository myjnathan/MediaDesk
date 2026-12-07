// Bridges a PiAgentRuntime into the existing SubagentCoordinator so Workshop
// subagent runs emit the runtime's real tool/turn progress instead of a
// placeholder loop. Cancelling the subagent aborts the in-flight Pi Agent turn.

import type { SubagentCoordinator } from "../subagents/subagent-coordinator.ts";
import type {
  PiAgentProgressEvent,
  PiAgentRuntime,
  PiAgentPromptResult,
} from "./pi-agent-runtime.ts";

export const PI_AGENT_SUBAGENT_TYPE = "pi-agent";

export interface PiSubagentBridgeOptions {
  type?: string;
  sessionIdFor?: (input: unknown) => string;
  promptFor?: (input: unknown) => string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function defaultSessionId(input: unknown): string {
  if (isRecord(input) && typeof input.sessionId === "string" && input.sessionId.trim().length > 0) {
    return input.sessionId.trim();
  }
  return "subagent";
}

function defaultPrompt(input: unknown): string {
  if (isRecord(input) && typeof input.message === "string") return input.message;
  return "";
}

export function formatPiProgress(event: PiAgentProgressEvent): string {
  switch (event.type) {
    case "agent_start":
      return "Pi Agent 会话开始";
    case "turn_start":
      return "Pi Agent 回合开始";
    case "text_delta":
      return `Pi Agent 输出：${event.delta}`;
    case "tool_start":
      return `调用工具 ${event.toolName}`;
    case "tool_end":
      return `工具 ${event.toolName}${event.isError ? "失败" : "完成"}`;
    case "turn_end":
      return `回合结束（${event.toolResults.length} 个工具结果）`;
    case "agent_end":
      return "Pi Agent 会话结束";
  }
}

export function registerPiAgentSubagent(
  coordinator: SubagentCoordinator,
  runtime: PiAgentRuntime,
  options: PiSubagentBridgeOptions = {},
): void {
  const type = options.type ?? PI_AGENT_SUBAGENT_TYPE;
  coordinator.register(type, async (input, context) => {
    const prompt = (options.promptFor?.(input) ?? defaultPrompt(input)).trim();
    if (prompt.length === 0) {
      throw new Error("pi_agent_prompt_required");
    }
    const sessionId = options.sessionIdFor?.(input) ?? defaultSessionId(input);
    const onAbort = () => {
      runtime.abort(sessionId);
    };
    context.signal.addEventListener("abort", onAbort, { once: true });
    try {
      const result: PiAgentPromptResult = await runtime.prompt(sessionId, prompt, {
        signal: context.signal,
        onProgress: (event) => context.emit(formatPiProgress(event)),
      });
      return result;
    } finally {
      context.signal.removeEventListener("abort", onAbort);
    }
  });
}
