import { MediaDeskRuntimeError } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import { SubagentError } from "../../../../packages/core/src/subagents/subagent-coordinator.ts";
import type {
  RemoteBriefing,
  RemotePlatformSnapshot,
  RemoteSubagent,
} from "../../../../packages/core/src/contracts/remote-api.ts";
import type { McpServerSummary } from "../../../../packages/core/src/mcp-client/types.ts";
import {
  buildCompliantTweet,
  buildComposerUrl,
} from "../../../../packages/core/src/studio/tweet.ts";
import { tagLinksForPlatform } from "../../../../packages/core/src/studio/utm.ts";
import { UtmPresetStore } from "../../../../packages/core/src/studio/utm-store.ts";
import type {
  DraftCreateResponse,
  OpenComposerResponse,
  SubagentCancelResponse,
  WorkspaceDraft,
  WorkspaceSnapshot,
  WorkspaceStyleView,
  WorkspaceTodayView,
} from "../shared/ipc-contract.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, nonEmptyString, ok, readOptionalRecord } from "./ipc-result.ts";

const STYLE_KEY = "style/STYLE.md";
const MAX_STYLE_CONTENT = 20000;
const MAX_SUBAGENT_TYPE = 64;
const MAX_SUBAGENT_INPUT = 16384;

export function createWorkspaceHandlers(
  deps: DesktopIpcDependencies,
): Partial<IpcHandlers> {
  const utmStore = deps.storage ? new UtmPresetStore({ storage: deps.storage }) : null;
  return {
    "workspace:snapshot": async () => {
      try {
        let latestBriefing: RemoteBriefing | null = null;
        let snapshots: RemotePlatformSnapshot[] = [];
        let drafts: WorkspaceDraft[] = [];
        let subagents: RemoteSubagent[] = [];
        let mcpServers: McpServerSummary[] = [];
        let style: WorkspaceStyleView = { exists: false, content: "" };

        if (deps.runtime) {
          latestBriefing = await deps.runtime.latestBriefing();
          snapshots = await deps.runtime.listSnapshots();
          drafts = await deps.runtime.listDrafts();
          const byId = new Map<string, RemoteSubagent>();
          for (const record of await deps.runtime.listSubagents()) byId.set(record.id, record);
          for (const record of deps.runtime.subagents.list()) byId.set(record.id, record);
          subagents = [...byId.values()];
        }
        if (deps.mcp) mcpServers = deps.mcp.listServers();
        if (deps.storage) {
          const content = await deps.storage.readText(STYLE_KEY);
          style = { exists: content !== null, content: content ?? "" };
        }

        const today: WorkspaceTodayView = {
          latestBriefing,
          snapshots,
          tier: deps.ledger.tier,
          remaining: deps.ledger.remaining,
        };
        return ok<WorkspaceSnapshot>({ today, drafts, subagents, mcpServers, style });
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },

    "subagents:start": async (payload) => {
      if (!isRecord(payload) || typeof payload.type !== "string") return fail("INVALID_PAYLOAD");
      const type = payload.type.trim();
      if (type.length < 1 || type.length > MAX_SUBAGENT_TYPE) return fail("INVALID_PAYLOAD");
      if (payload.input !== undefined) {
        let serialized: string | undefined;
        try {
          serialized = JSON.stringify(payload.input);
        } catch {
          return fail("INVALID_PAYLOAD");
        }
        if (typeof serialized === "string" && serialized.length > MAX_SUBAGENT_INPUT) {
          return fail("INVALID_PAYLOAD");
        }
      }
      if (!deps.runtime) return fail("INTERNAL_ERROR");
      try {
        return ok<RemoteSubagent>(await deps.runtime.startSubagent(type, payload.input));
      } catch (error) {
        if (error instanceof SubagentError && error.code === "unknown_type") {
          return fail("UNKNOWN_SUBAGENT");
        }
        return fail("INTERNAL_ERROR");
      }
    },

    "subagents:cancel": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      if (!deps.runtime) return fail("INTERNAL_ERROR");
      return ok<SubagentCancelResponse>({ id, cancelled: deps.runtime.subagents.cancel(id) });
    },

    "style:save": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      if (typeof payload.content !== "string" || payload.content.length > MAX_STYLE_CONTENT) {
        return fail("INVALID_PAYLOAD");
      }
      if (!deps.storage) return fail("INTERNAL_ERROR");
      try {
        await deps.storage.writeText(STYLE_KEY, payload.content);
        return ok({ saved: true });
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },

    "drafts:create": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");
      if (record.title !== undefined && typeof record.title !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (record.markdown !== undefined && typeof record.markdown !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (!deps.runtime) return fail("INTERNAL_ERROR");
      try {
        const draft = await deps.runtime.createDraft({
          title: typeof record.title === "string" ? record.title : undefined,
          markdown: typeof record.markdown === "string" ? record.markdown : undefined,
        });
        return ok<DraftCreateResponse>({ draft });
      } catch (error) {
        if (error instanceof MediaDeskRuntimeError && error.code === "invalid_payload") {
          return fail("INVALID_PAYLOAD");
        }
        return fail("INTERNAL_ERROR");
      }
    },

    "x:open-composer": async (payload) => {
      if (!isRecord(payload) || typeof payload.text !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (!deps.openExternal) return fail("COMPOSER_UNAVAILABLE");
      const text = payload.text.slice(0, 280);
      const url = `https://x.com/compose/post?text=${encodeURIComponent(text)}`;
      try {
        await deps.openExternal(url);
        return ok<OpenComposerResponse>({ opened: true, url });
      } catch {
        return fail("COMPOSER_UNAVAILABLE");
      }
    },

    "x:copy-compliant-tweet": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");
      const hasDraft = record.draftId !== undefined;
      const hasMarkdown = record.markdown !== undefined;
      if (hasDraft === hasMarkdown) return fail("INVALID_PAYLOAD");
      if (record.title !== undefined && typeof record.title !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (!deps.clipboard || !deps.openExternal) return fail("COMPOSER_UNAVAILABLE");

      let markdown: string;
      let title: string | undefined;
      if (hasDraft) {
        const draftId = nonEmptyString(record.draftId);
        if (!draftId || !deps.runtime) return fail("INVALID_PAYLOAD");
        try {
          const draft = await deps.runtime.getDraft(draftId);
          const resolved = deps.runtime.variantStore
            ? await deps.runtime.variantStore.resolve(draftId, "x", draft.title, draft.markdown)
            : draft;
          markdown = resolved.markdown;
          title = typeof record.title === "string" ? record.title : resolved.title;
        } catch (error) {
          if (error instanceof MediaDeskRuntimeError && error.code === "draft_not_found") {
            return fail("DRAFT_NOT_FOUND");
          }
          return fail("INTERNAL_ERROR");
        }
      } else {
        if (typeof record.markdown !== "string") return fail("INVALID_PAYLOAD");
        markdown = record.markdown;
        title = typeof record.title === "string" ? record.title : undefined;
      }

      let trackedUrl: string | undefined;
      if (utmStore) {
        try {
          const preset = await utmStore.get("x");
          if (preset.enabled) trackedUrl = tagLinksForPlatform(markdown, preset).taggedUrls[0];
        } catch (error) {
          console.warn("Unable to read the UTM preset for the X copy.", error);
        }
      }

      const tweet = buildCompliantTweet({ title, markdown, trackedUrl });
      if (tweet.text.trim().length === 0) return fail("TWEET_EMPTY");
      try {
        if (deps.clipboard.writeText) deps.clipboard.writeText(tweet.text);
        else deps.clipboard.write({ text: tweet.text });
        const composerUrl = buildComposerUrl(tweet.text);
        await deps.openExternal(composerUrl);
        return ok({
          copied: true as const,
          text: tweet.text,
          composerUrl,
          warnings: tweet.warnings,
        });
      } catch {
        return fail("COMPOSER_UNAVAILABLE");
      }
    },
  };
}
