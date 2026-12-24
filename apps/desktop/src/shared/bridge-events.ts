const BRIDGE_EVENT_CHANNELS = ["workspace-interrupted", "dsh-chat:snapshot", "dsh-workbench:presentation"] as const;
export type BridgeEventChannel = (typeof BRIDGE_EVENT_CHANNELS)[number];

export function isBridgeEventChannel(value: unknown): value is BridgeEventChannel {
  return typeof value === "string" && (BRIDGE_EVENT_CHANNELS as readonly string[]).includes(value);
}
