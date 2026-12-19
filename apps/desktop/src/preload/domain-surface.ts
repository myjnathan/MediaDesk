// Domain-scoped preload namespaces. Each namespace can only dispatch IPC
// channels covered by its own prefix allowlist; cross-domain calls are rejected
// before they ever reach ipcRenderer.invoke, shrinking the preload attack
// surface without breaking window.creatorhub.invoke / on.

import { IPC_CHANNELS, isIpcChannel } from "../shared/ipc-contract.ts";

export type PreloadDomainKey =
  | "workspace"
  | "studio"
  | "agent"
  | "cli"
  | "platforms"
  | "schedule"
  | "accounts"
  | "mcp"
  | "media"
  | "companion";

export interface DomainInvoker {
  readonly invoke: (action: string, payload?: unknown) => Promise<unknown>;
  readonly channels: readonly string[];
}

export type CreatorHubDomainSurface = Readonly<Record<PreloadDomainKey, DomainInvoker>>;

const DOMAIN_PREFIXES: Readonly<Record<PreloadDomainKey, readonly string[]>> = Object.freeze({
  workspace: [
    "workspace:",
    "briefing:",
    "ideas:",
    "goals:",
    "analytics:",
    "templates:",
    "calendar:",
    "library:",
    "import:",
    "review:",
    "links:",
    "automation:",
    "viral-topics:",
  ],
  studio: ["studio:"],
  agent: ["agent:"],
  cli: ["cli:"],
  platforms: ["platforms:", "x:"],
  schedule: ["schedule:", "evergreen:", "content-mix:"],
  accounts: ["vault:", "llm:", "billing:", "apikeys:", "muse:"],
  mcp: ["mcp:"],
  media: ["media:"],
  companion: ["companion:", "tailremote:"],
});

function outsideScope(): Promise<unknown> {
  return Promise.resolve({
    ok: false,
    error: { code: "UNKNOWN_CHANNEL", message: "Channel outside domain scope" },
  });
}

function channelsFor(prefixes: readonly string[]): readonly string[] {
  return Object.freeze(
    IPC_CHANNELS.filter((channel) => prefixes.some((prefix) => channel.startsWith(prefix))),
  );
}

export function createDomainSurface(
  rawInvoke: (channel: string, payload?: unknown) => Promise<unknown>,
): CreatorHubDomainSurface {
  const surface = {} as Record<PreloadDomainKey, DomainInvoker>;
  const entries = Object.entries(DOMAIN_PREFIXES) as Array<[PreloadDomainKey, readonly string[]]>;
  for (const [domain, prefixes] of entries) {
    const primaryPrefix = prefixes[0] ?? "";
    const invoke = (action: string, payload?: unknown): Promise<unknown> => {
      const channel = action.includes(":") ? action : `${primaryPrefix}${action}`;
      const inScope = prefixes.some((prefix) => channel.startsWith(prefix));
      if (!inScope || !isIpcChannel(channel)) return outsideScope();
      return rawInvoke(channel, payload);
    };
    surface[domain] = Object.freeze({ invoke, channels: channelsFor(prefixes) });
  }
  return Object.freeze(surface) as CreatorHubDomainSurface;
}
