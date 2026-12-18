// Bridges real workspace/agent events into the Muse reducer and runs the
// settling clock. Pure mapping lives in museEventForAgentProgress so it can be
// unit tested without a DOM; the subscription only forwards real IPC payloads.

import {
  AGENT_PROGRESS_CHANNEL,
  isAgentProgressEvent,
  type AgentProgressEvent,
} from "../../shared/ipc-contract.ts";
import { subscribe } from "../ipc.ts";
import { useMuseStore } from "./muse-store.ts";
import { useWorkshopStore } from "./workshop-store.ts";
import type { MuseInteractionEvent } from "../../../../../packages/core/src/muse-3d/index.ts";

export function museEventForAgentProgress(
  payload: AgentProgressEvent | null | undefined,
): MuseInteractionEvent | null {
  if (!payload) return null;
  if (payload.kind === "stream") return { type: "agent-stream" };
  if (payload.kind === "tool") {
    return { type: "tool-call", tool: payload.toolName ?? "tool" };
  }
  return null;
}

function readInactivityOverride(search: string): number | null {
  const raw = new URLSearchParams(search).get("muse-inactivity-ms");
  if (raw === null) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function startMuseBridge(): () => void {
  const override = readInactivityOverride(window.location.search);
  if (override !== null) useMuseStore.getState().setInactivityMs(override);

  const unsubscribe = subscribe(AGENT_PROGRESS_CHANNEL, (payload) => {
    if (!isAgentProgressEvent(payload)) return;
    useWorkshopStore.getState().handleAgentProgress(payload);
    const event = museEventForAgentProgress(payload);
    if (event) useMuseStore.getState().dispatch(event);
  });
  const timer = window.setInterval(() => useMuseStore.getState().tick(), 500);
  return () => {
    unsubscribe();
    window.clearInterval(timer);
  };
}
