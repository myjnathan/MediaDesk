import { resolveDshHome } from "./dsh-home.ts";

export const MEDIADESK_ENV_SERVER_URL = "MEDIADESK_SERVER_URL";
export const MEDIADESK_ENV_API_KEY = "MEDIADESK_API_KEY";

export interface DshAcpLaunchSpec {
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string;
}

export interface BuildDshLaunchSpecOptions {
  dshHome?: string;
  serverUrl: string;
  apiKey: string;
  command?: string;
}

export function buildDshAcpLaunchSpec(options: BuildDshLaunchSpecOptions): DshAcpLaunchSpec {
  if (options.serverUrl.trim().length === 0) {
    throw new Error("serverUrl is required to build a DSH launch spec");
  }
  if (options.apiKey.trim().length === 0) {
    throw new Error("apiKey is required to build a DSH launch spec");
  }
  const dshHome = options.dshHome ?? resolveDshHome();
  return {
    command: options.command ?? "dsh",
    args: ["acp", "--home", dshHome],
    env: {
      DSH_HOME: dshHome,
      [MEDIADESK_ENV_SERVER_URL]: options.serverUrl,
      [MEDIADESK_ENV_API_KEY]: options.apiKey,
    },
    cwd: dshHome,
  };
}
