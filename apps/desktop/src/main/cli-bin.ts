#!/usr/bin/env node
// Standalone `mediadesk` CLI executable backed by MediaDesk's local SQLite
// storage and encrypted vault. Reuses the exact same CLI engine as the
// embedded Pi Agent harness.

import {
  formatCliOutput,
  parseCliArgs,
  runMediaDeskCli,
} from "../../../../packages/core/src/cli/index.ts";
import { IdeaStore } from "../../../../packages/core/src/ideas/index.ts";
import { createDesktopServices } from "./desktop-services.ts";
import { createDesktopCliHost } from "./cli-host.ts";

async function main(): Promise<void> {
  const rawArgv = process.argv.slice(2);
  const parsed = parseCliArgs(rawArgv);
  const dataDirFlag = typeof parsed.flags["data-dir"] === "string"
    ? parsed.flags["data-dir"]
    : undefined;
  const asJson = parsed.flags.json === true || parsed.flags.j === true;

  const filteredArgv: string[] = [];
  for (let i = 0; i < rawArgv.length; i += 1) {
    const token = rawArgv[i]!;
    if (token === "--data-dir") {
      i += 1;
      continue;
    }
    if (token.startsWith("--data-dir=")) continue;
    filteredArgv.push(token);
  }

  const services = createDesktopServices(dataDirFlag ? { dataDir: dataDirFlag } : {});
  services.ideasStore = new IdeaStore({
    storage: services.storage,
    now: services.now,
    createDraft: async ({ title, markdown }) => {
      const draft = await services.runtime.createDraft({ title, markdown });
      return { id: draft.id };
    },
  });

  const host = createDesktopCliHost(services);
  if (!host) {
    console.error("Failed to initialize MediaDesk CLI host.");
    process.exitCode = 1;
    return;
  }

  try {
    const result = await runMediaDeskCli(filteredArgv, host);
    console.log(formatCliOutput(result, asJson));
    if (!result.ok) process.exitCode = 1;
  } finally {
    services.schedule?.dispose();
    await services.companion?.dispose();
    await services.mcp.close();
  }
}

await main();
