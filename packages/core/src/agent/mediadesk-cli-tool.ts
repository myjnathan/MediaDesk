// Exposes the full MediaDesk CLI surface as an in-process Pi Agent tool so the
// embedded harness can inspect, configure, and modify drafts, ideas, schedule,
// goals, STYLE.md, LLM providers, MCP sources, and TailRemote safely without
// ever invoking a shell or violating Draft-First (no public auto-publish).

import { Type } from "@mariozechner/pi-ai";
import type { AgentTool } from "@mariozechner/pi-agent-core";
import { runMediaDeskCli, type CliHost, type CliResult } from "../cli/index.ts";

const CliParams = Type.Object({
  command: Type.String({
    minLength: 1,
    maxLength: 8_000,
    description:
      'MediaDesk CLI command without shell operators, e.g. "status", "draft list", "idea add --title \\"选题\\"", "goals set-target --words 1500", "style set --content \\"...\\"", "llm list", "schedule next-slot --platform wechat-mp". Run "help" to list all commands.',
  }),
});

export const MEDIADESK_CLI_TOOL_NAME = "mediadesk_cli";

export function createMediaDeskCliTool(
  host: CliHost,
): AgentTool<typeof CliParams, CliResult> {
  return {
    name: MEDIADESK_CLI_TOOL_NAME,
    label: "执行 MediaDesk CLI",
    description:
      "Execute any MediaDesk CLI command to inspect or configure drafts, ideas, schedule, writing goals, STYLE.md, LLM providers, MCP sources, or TailRemote. Strictly Draft-First: public auto-publish is structurally blocked.",
    parameters: CliParams,
    execute: async (_toolCallId, args) => {
      const result = await runMediaDeskCli(args.command, host);
      return {
        content: [{ type: "text", text: JSON.stringify(result) }],
        details: result,
      };
    },
  };
}
