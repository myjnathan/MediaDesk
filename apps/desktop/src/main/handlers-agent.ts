import { creatorTurn, lookup, rememberRequest } from "./creator-tools.ts";
import { stopStudioGeneration } from "./studio-generation.ts";
// IPC surface for the Pi Agent powered Workshop chat. Prompts run through
// PiAgentRuntime (multi-step tool loop, persisted per session) and stream the
// tool trace back as compact chips. Draft proposals are returned as review-only
// diff hunks; nothing here writes, publishes or pushes.

import { readCreatorProfile } from "../../../../packages/core/src/agent/creator-profile.ts";
import { buildHarnessSystemPrompt, type HarnessDraftContext } from "../../../../packages/core/src/agent/harness-prompt.ts";
import { MEDIADESK_CLI_TOOL_NAME } from "../../../../packages/core/src/agent/mediadesk-cli-tool.ts";
import { normalizeAssistantReply } from "../../../../packages/core/src/agent/output-normalizer.ts";
import { PiAgentError } from "../../../../packages/core/src/agent/pi-agent-runtime.ts";
import type { PiAgentProgressEvent } from "../../../../packages/core/src/agent/pi-agent-runtime.ts";
import { countWords } from "../../../../packages/core/src/goals/index.ts";
import { applyParagraphHunks } from "../../../../packages/core/src/studio/diff.ts";
import type { ParagraphHunk } from "../../../../packages/core/src/studio/diff.ts";
import type { MediaDeskRuntime } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import {
  PI_AGENT_UI_SESSION_ID,
} from "../shared/ipc-contract.ts";
import type {
  AgentAbortResponse,
  AgentPromptResponse,
  AgentResetResponse,
  AgentToolTrace,
  StudioDiffProposal,
} from "../shared/ipc-contract.ts";
import { createAgentMultimodalHost, extractAgentAttachments } from "./agent-multimodal-host.ts";
import { AgentRuntimeCache, AgentSetupError } from "./agent-bootstrap.ts";
import { createDesktopCliHost } from "./cli-host.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, nonEmptyString, ok } from "./ipc-result.ts";
import { STUDIO_STYLE_KEY } from "./studio-support.ts";
import { buildWorkspaceSummary } from "./agent-workspace-summary.ts";

const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const MAX_PROMPT_LENGTH = 8_000;
const SUMMARY_LIMIT = 120;
const PROPOSAL_TOOL = "propose_draft_edit";

function readSessionId(payload: Record<string, unknown>): string | null {
  if (payload.sessionId === undefined || payload.sessionId === null) {
    return PI_AGENT_UI_SESSION_ID;
  }
  if (typeof payload.sessionId !== "string" || !SESSION_ID_PATTERN.test(payload.sessionId)) {
    return null;
  }
  return payload.sessionId;
}

function toolDetails(result: unknown): unknown {
  if (isRecord(result) && "details" in result) return result.details;
  return result;
}

function summarizeToolResult(result: unknown): string {
  const details = toolDetails(result);
  let text: string;
  if (typeof details === "string") {
    text = details;
  } else {
    try {
      text = JSON.stringify(details) ?? "";
    } catch (error) {
      console.warn("Pi agent tool result could not be serialised.", error);
      text = "";
    }
  }
  const compact = text.replace(/\s+/g, " ").trim();
  if (compact.length <= SUMMARY_LIMIT) return compact;
  return `${compact.slice(0, SUMMARY_LIMIT - 1)}…`;
}

function buildTrace(events: readonly PiAgentProgressEvent[]): AgentToolTrace[] {
  const trace: AgentToolTrace[] = [];
  for (const event of events) {
    if (event.type !== "tool_end") continue;
    trace.push({
      toolCallId: event.toolCallId,
      toolName: event.toolName,
      status: event.isError ? "error" : "ok",
      summary: summarizeToolResult(event.result),
    });
  }
  return trace;
}

function isParagraphHunk(value: unknown): value is ParagraphHunk {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.kind === "string" &&
    typeof value.oldStart === "number" &&
    typeof value.newStart === "number" &&
    Array.isArray(value.oldLines) &&
    Array.isArray(value.newLines)
  );
}

async function extractProposal(
  runtime: MediaDeskRuntime,
  events: readonly PiAgentProgressEvent[],
): Promise<StudioDiffProposal | undefined> {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event?.type !== "tool_end") continue;
    if (event.toolName !== PROPOSAL_TOOL || event.isError) continue;
    const details = toolDetails(event.result);
    if (!isRecord(details) || typeof details.draftId !== "string") continue;
    if (!Array.isArray(details.hunks)) continue;
    const hunks = details.hunks.filter(isParagraphHunk);
    if (hunks.length === 0) continue;
    try {
      const draft = await runtime.getDraft(details.draftId);
      const accepted = hunks.map((hunk) => hunk.id);
      return {
        base: draft.markdown,
        proposed: applyParagraphHunks(draft.markdown, hunks, accepted),
        hunks,
        draftId: draft.id,
      };
    } catch (error) {
      console.warn("Pi agent draft proposal could not be resolved against the draft.", error);
      return undefined;
    }
  }
  return undefined;
}

function agentFailure(error: unknown) {
  if (error instanceof AgentSetupError) return fail(error.code);
  if (error instanceof PiAgentError) {
    switch (error.code) {
      case "busy":
        return fail("REQUEST_CONFLICT");
      case "invalid_session":
      case "invalid_prompt":
        return fail("INVALID_PAYLOAD");
      case "closed":
      case "corrupt_session":
        return fail("INTERNAL_ERROR");
      default:
        return fail("EDIT_FAILED");
    }
  }
  return fail("EDIT_FAILED");
}

function didMutateWorkspace(events: readonly PiAgentProgressEvent[]): boolean {
  for (const event of events) {
    if (event.type !== "tool_end" || event.isError) continue;
    if (event.toolName !== MEDIADESK_CLI_TOOL_NAME) continue;
    const details = toolDetails(event.result);
    if (isRecord(details) && details.mutated === true) return true;
  }
  return false;
}

async function resolveTurnSystemPrompt(
  deps: DesktopIpcDependencies,
  payload: Record<string, unknown>,
  message: string,
  cliAvailable: boolean,
  multimodalAvailable: boolean,
): Promise<string> {
  let styleMarkdown = "";
  try {
    styleMarkdown = (await deps.storage?.readText(STUDIO_STYLE_KEY)) ?? "";
  } catch {
    styleMarkdown = "";
  }
  const rawContext = isRecord(payload.context) ? payload.context : null;
  const activeTab =
    rawContext && typeof rawContext.activeTab === "string" ? rawContext.activeTab : undefined;
  const draftId =
    rawContext && typeof rawContext.selectedDraftId === "string" && rawContext.selectedDraftId.length > 0
      ? rawContext.selectedDraftId
      : null;
  const targetPlatform =
    rawContext && typeof rawContext.targetPlatform === "string" && rawContext.targetPlatform.length > 0
      ? rawContext.targetPlatform
      : null;
  const now = deps.now ? deps.now() : new Date();
  const profilePromise = deps.storage ? readCreatorProfile(deps.storage) : Promise.resolve(null);
  const [draftResult, summaryResult, profileResult] = await Promise.allSettled([
    draftId && deps.runtime ? deps.runtime.getDraft(draftId) : Promise.resolve(null),
    buildWorkspaceSummary(deps, now),
    profilePromise,
  ]);
  const draft = draftResult.status === "fulfilled" ? draftResult.value : null;
  const selectedDraft: HarnessDraftContext | null = draft
    ? {
        id: draft.id,
        title: draft.title,
        wordCount: countWords(draft.markdown),
        excerpt: draft.markdown,
      }
    : null;
  const workspaceSummary = summaryResult.status === "fulfilled" ? summaryResult.value : undefined;
  const creatorProfile = profileResult.status === "fulfilled" ? profileResult.value : null;

  return buildHarnessSystemPrompt({
    now,
    ...(activeTab ? { activeTab } : {}),
    selectedDraft,
    styleMarkdown,
    cliAvailable,
    ...(workspaceSummary ? { workspaceSummary } : {}),
    ...(creatorProfile ? { creatorProfile } : {}),
    ...(targetPlatform ? { targetPlatform } : {}),
    userMessage: message,
    multimodalAvailable,
  });
}

export function createAgentHandlers(deps: DesktopIpcDependencies): Partial<IpcHandlers> {
  const cliHost = createDesktopCliHost(deps);
  const multimodalHost = deps.runtime && deps.storage ? createAgentMultimodalHost(deps) : null;
  const cache =
    deps.runtime && deps.storage
      ? new AgentRuntimeCache({
          vault: deps.vault,
          storage: deps.storage,
          runtime: deps.runtime,
          cliHost,
          multimodalHost,
          ...(deps.mcp ? { mcp: deps.mcp } : {}),
          ...(deps.scheduleStore ? { scheduleStore: deps.scheduleStore } : {}),
          ...(deps.scheduleQueue ? { scheduleQueue: deps.scheduleQueue } : {}),
          ...(deps.now ? { now: deps.now } : {}),
        })
      : null;
  const inFlight = new Map<string, AbortController>();

  return {
    "agent:prompt": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const sessionId = readSessionId(payload);
      if (!sessionId) return fail("INVALID_PAYLOAD");
      const message = nonEmptyString(payload.message);
      if (!message || message.length > MAX_PROMPT_LENGTH) return fail("INVALID_PAYLOAD");
      if (inFlight.has(sessionId)) return fail("REQUEST_CONFLICT");

      if (/^\/search(?:\s|$)/i.test(message)) {
        const controller = new AbortController();
        inFlight.set(sessionId, controller);
        try {
          const reply = await lookup(deps, message, controller.signal);
          return ok({ sessionId, reply, stopReason: "stop", trace: [] });
        } catch (error) {
          if (controller.signal.aborted) return ok({ sessionId, reply: "已停止搜索。", stopReason: "aborted", trace: [] });
          return agentFailure(error);
        } finally {
          inFlight.delete(sessionId);
        }
      }
      try {
        const saved = await rememberRequest(deps, message);
        if (saved) return ok({ sessionId, reply: saved, stopReason: "stop", trace: [] });
      } catch { return fail("INTERNAL_ERROR", "未能更新本地记忆，请检查存储。"); }
      if (!cache) return fail("INTERNAL_ERROR");
      let runtime;
      try {
        runtime = cache.get().runtime;
      } catch (error) {
        return agentFailure(error);
      }
      const systemPrompt = await resolveTurnSystemPrompt(
        deps,
        payload,
        message,
        Boolean(cliHost),
        Boolean(multimodalHost),
      );
      const controller = new AbortController();
      inFlight.set(sessionId, controller);
      const events: PiAgentProgressEvent[] = [];
      let pendingDelta = "";
      let lastFlushAt = 0;
      const flushDelta = () => {
        if (pendingDelta.length === 0) return;
        const chunk = pendingDelta;
        pendingDelta = "";
        lastFlushAt = Date.now();
        deps.emitAgentProgress?.({ sessionId, kind: "stream", delta: chunk });
      };
      try {
        const extra = await creatorTurn(deps, message, "", controller.signal);
        controller.signal.throwIfAborted();
        const result = await runtime.prompt(sessionId, message, {
          signal: controller.signal,
          systemPrompt: systemPrompt + extra.context,
          onProgress: (event) => {
            events.push(event);
            if (event.type === "turn_start") {
              pendingDelta = "";
              lastFlushAt = 0;
            } else if (event.type === "text_delta") {
              pendingDelta += event.delta;
              if (lastFlushAt === 0 || Date.now() - lastFlushAt >= 48) {
                flushDelta();
              }
            } else if (event.type === "tool_start") {
              flushDelta();
              deps.emitAgentProgress?.({
                sessionId,
                kind: "tool",
                toolName: event.toolName,
              });
            } else if (event.type === "turn_end" || event.type === "agent_end") {
              flushDelta();
            }
          },
        });
        flushDelta();
        const normalized = normalizeAssistantReply(result.reply);
        const response: AgentPromptResponse = {
          sessionId: result.sessionId,
          reply: normalized.reply + extra.notice,
          stopReason: result.stopReason,
          trace: buildTrace(events),
        };
        if (normalized.reasoning) response.reasoning = normalized.reasoning;
        if (didMutateWorkspace(events)) response.mutated = true;
        if (result.errorMessage !== undefined) response.errorMessage = result.errorMessage;
        const diff = await extractProposal(deps.runtime!, events);
        if (diff) response.diff = diff;
        const attachments = await extractAgentAttachments(events, deps.dataDir);
        if (attachments.length > 0) response.attachments = attachments;
        return ok(response);
      } catch (error) {
        return agentFailure(error);
      } finally {
        inFlight.delete(sessionId);
      }
    },

    "agent:abort": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const sessionId = readSessionId(payload);
      if (!sessionId) return fail("INVALID_PAYLOAD");
      const studioStopped = sessionId === PI_AGENT_UI_SESSION_ID && deps.runtime && stopStudioGeneration(deps.runtime);
      const controller = inFlight.get(sessionId);
      controller?.abort();
      const aborted = cache?.peek()?.abort(sessionId) ?? false;
      const response: AgentAbortResponse = {
        sessionId,
        aborted: Boolean(studioStopped) || controller !== undefined || aborted,
      };
      return ok(response);
    },

    "agent:reset": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const sessionId = readSessionId(payload);
      if (!sessionId) return fail("INVALID_PAYLOAD");
      if (!cache) return fail("INTERNAL_ERROR");
      if (sessionId === PI_AGENT_UI_SESSION_ID && deps.runtime) stopStudioGeneration(deps.runtime);
      inFlight.get(sessionId)?.abort();
      inFlight.delete(sessionId);
      try {
        const runtime = cache.peek();
        if (runtime) await runtime.reset(sessionId);
        const response: AgentResetResponse = { sessionId };
        return ok(response);
      } catch (error) {
        return agentFailure(error);
      }
    },
  };
}
