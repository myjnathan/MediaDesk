// Renderer-facing bridge to the unified MediaDesk CLI engine. The Command
// Palette and any future caller reach the same `mediadesk` dispatcher used by
// the embedded Pi Agent; Draft-First refusals pass straight through as data.

import { runMediaDeskCli } from "../../../../packages/core/src/cli/index.ts";
import { createDesktopCliHost } from "./cli-host.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, nonEmptyString, ok } from "./ipc-result.ts";

const MAX_COMMAND_LENGTH = 4_000;

export function createCliHandlers(deps: DesktopIpcDependencies): Partial<IpcHandlers> {
  return {
    "cli:exec": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const command = nonEmptyString(payload.command);
      if (!command || command.length > MAX_COMMAND_LENGTH) return fail("INVALID_PAYLOAD");
      const host = createDesktopCliHost(deps);
      if (!host) return fail("INTERNAL_ERROR");
      return ok(await runMediaDeskCli(command, host));
    },
  };
}
