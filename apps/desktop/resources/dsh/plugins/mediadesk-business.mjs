import { pathToFileURL } from "node:url";
import { registerIllustrationTool } from "./mediadesk-illustration-tool.mjs";
import { registerReadTools } from "./mediadesk-read-tools.mjs";

// The reviewer-owned plugin has no npm install of its own. Resolve the official
// tool helper inside the exact DSH installation that loaded this file.
const toolsModulePath = process.env.MEDIADESK_DSH_TOOLS_PATH;
if (!toolsModulePath) throw new Error("MediaDesk business plugin is missing its official tools module");
const { defineTool } = await import(pathToFileURL(toolsModulePath).href);

export const name = "mediadesk-business";
export const inject = ["tools"];

async function callHost(route, body, timeoutMs = 10_000) {
  const endpoint = process.env.MEDIADESK_HOST_BRIDGE_URL;
  const token = process.env.MEDIADESK_HOST_BRIDGE_TOKEN;
  if (!endpoint || !token) throw new Error("MediaDesk host bridge is not configured");
  const response = await fetch(endpoint + route, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    let detail = "";
    try {
      const payload = await response.json();
      if (payload && typeof payload === "object" && typeof payload.message === "string") detail = payload.message.slice(0, 560);
      else if (payload && typeof payload === "object" && typeof payload.error === "string") detail = payload.error.slice(0, 80);
    } catch { detail = ""; }
    throw new Error(`MediaDesk host error ${response.status}${detail ? `: ${detail}` : ""}`);
  }
  return response.json();
}
const WORK_PROJECTION = {
  type: "object",
  additionalProperties: false,
  properties: {
    id: { type: "string", required: true },
    goal: { type: "string", required: true },
    updatedAt: { type: "string", required: true },
    xhs: {
      type: "object", required: true, additionalProperties: false,
      properties: {
        title: { type: "string", required: true },
        revision: { type: "integer", required: true },
        approval: { type: "string", required: true },
        cards: { type: "integer", required: true },
      },
    },
    x: {
      type: "object", required: true, additionalProperties: false,
      properties: {
        text: { type: "string", required: true },
        revision: { type: "integer", required: true },
        approval: { type: "string", required: true },
        posts: { type: "integer", required: true },
      },
    },
  },
};

const DELEGATE_PROJECTION = {
  type: "object", additionalProperties: false,
  properties: {
    id: { type: "string", required: true },
    draftId: { type: "string", required: true },
    platform: { type: "string", required: true },
    status: { type: "string", required: true },
    updatedAt: { type: "string", required: true },
    candidateTitle: { type: "string" },
    candidateSummary: { type: "string" },
  },
};

export function apply(ctx) {
  ctx.tools.register(defineTool({
    name: "works_list_recent",
    host: "independent",
    description: "List the currently authorized MediaDesk creator account's recently updated works. Read-only: returns bounded summaries and never edits, publishes, approves or reveals another account.",
    parameters: {
      limit: { type: "integer", description: "Maximum recent works to return, from 1 to 20 (default 5)." },
    },
    output: {
      schema: {
        type: "object", additionalProperties: false,
        properties: { works: { type: "array", required: true, items: WORK_PROJECTION } },
      },
      render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
    },
    async execute(args) {
      const limit = args.limit ?? 5;
      if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new Error("limit must be an integer from 1 to 20");
      const result = await callHost("/v1/works/recent", { limit });
      if (!result || !Array.isArray(result.works)) throw new Error("MediaDesk host returned an invalid works projection");
      return { works: result.works };
    },
  }));
  ctx.tools.register(defineTool({
    name: "delegates_list",
    host: "independent",
    description: "List background publishing delegates belonging to the currently authorized MediaDesk creator account. Read-only: returns bounded status/title summaries, never creates, pauses, resumes, revokes or publishes.",
    parameters: {
      limit: { type: "integer", description: "Maximum delegates to return, from 1 to 20 (default 10)." },
    },
    output: {
      schema: {
        type: "object", additionalProperties: false,
        properties: { delegates: { type: "array", required: true, items: DELEGATE_PROJECTION } },
      },
      render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
    },
    async execute(args) {
      const limit = args.limit ?? 10;
      if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new Error("limit must be an integer from 1 to 20");
      const result = await callHost("/v1/delegates/list", { limit });
      if (!result || !Array.isArray(result.delegates)) throw new Error("MediaDesk host returned an invalid delegates projection");
      return { delegates: result.delegates };
    },
  }));
  ctx.tools.register(defineTool({
    name: "delegate_pause_request",
    host: "independent",
    description: "Request to pause one active background delegate in the currently authorized MediaDesk creator account. This only creates a pending proposal for the human: no state changes until the user explicitly clicks Confirm in MediaDesk's left pane. After confirmation, call delegates_list to observe the actual status. Never pass another account or other mutation parameters.",
    parameters: {
      id: { type: "string", required: true, description: "Exact delegate id returned by delegates_list for the current account." },
    },
    output: {
      schema: {
        type: "object", additionalProperties: false,
        properties: {
          status: { type: "string", required: true },
          actionId: { type: "string" },
          kind: { type: "string" },
          title: { type: "string" },
          summary: { type: "string" },
          expiresAt: { type: "string" },
          currentStatus: { type: "string" },
        },
      },
      render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
    },
    async execute(args) {
      return await callHost("/v1/delegates/pause", { id: args.id });
    },
  }));
  ctx.tools.register(defineTool({
    name: "delegate_resume_request",
    host: "independent",
    description: "Request to resume one paused or stopped background delegate in the currently authorized MediaDesk creator account. Only creates a pending human confirmation: resuming may continue model calls and incur usage. No change until the user explicitly confirms in MediaDesk. Then read delegates_list for actual status. Never pass another account or other mutation parameters.",
    parameters: {
      id: { type: "string", required: true, description: "Exact delegate id returned by delegates_list for the current account." },
    },
    output: {
      schema: {
        type: "object", additionalProperties: false,
        properties: {
          status: { type: "string", required: true },
          actionId: { type: "string" }, kind: { type: "string" }, title: { type: "string" },
          summary: { type: "string" }, expiresAt: { type: "string" }, currentStatus: { type: "string" },
        },
      },
      render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
    },
    async execute(args) { return await callHost("/v1/delegates/resume", { id: args.id }); },
  }));
  ctx.tools.register(defineTool({
    name: "delegate_revoke_request",
    host: "independent",
    description: "Request to revoke one active, paused or stopped background delegate in the currently authorized MediaDesk creator account. Only creates a pending human confirmation: revocation is irreversible and does not delete works or publish. No change until the user explicitly confirms in MediaDesk. Then read delegates_list for actual status. Never pass another account or other mutation parameters.",
    parameters: {
      id: { type: "string", required: true, description: "Exact delegate id returned by delegates_list for the current account." },
    },
    output: {
      schema: {
        type: "object", additionalProperties: false,
        properties: {
          status: { type: "string", required: true },
          actionId: { type: "string" }, kind: { type: "string" }, title: { type: "string" },
          summary: { type: "string" }, expiresAt: { type: "string" }, currentStatus: { type: "string" },
        },
      },
      render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
    },
    async execute(args) { return await callHost("/v1/delegates/revoke", { id: args.id }); },
  }));
  ctx.tools.register(defineTool({
    name: "schedule_list",
    host: "independent",
    description: "List scheduled items for the currently authorized MediaDesk creator account. Read-only bounded projection of local plan entries; does not publish, complete or remove anything.",
    parameters: { limit: { type: "integer", description: "Maximum entries from 1 to 20 (default 10)." } },
    output: {
      schema: {
        type: "object", additionalProperties: false,
        properties: {
          schedule: {
            type: "array", required: true,
            items: {
              type: "object", additionalProperties: false,
              properties: {
                id: { type: "string", required: true }, draftId: { type: "string", required: true },
                platform: { type: "string", required: true }, plannedAt: { type: "string", required: true },
                status: { type: "string", required: true },
              },
            },
          },
        },
      },
      render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
    },
    async execute(args) {
      const limit = args.limit ?? 10;
      if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new Error("limit must be an integer from 1 to 20");
      const result = await callHost("/v1/schedule/list", { limit });
      if (!result || !Array.isArray(result.schedule)) throw new Error("MediaDesk host returned an invalid schedule projection");
      return { schedule: result.schedule.map((row) => ({ ...row, plannedAt: typeof row.plannedAt === "string" ? row.plannedAt : "" })) };
    },
  }));
  ctx.tools.register(defineTool({
    name: "task_cancel_request",
    host: "independent",
    description: "Request to cancel one schedule entry belonging to the currently authorized MediaDesk creator account. Only creates a pending human confirmation; nothing changes until the user explicitly clicks Confirm in MediaDesk. Cancellation removes the schedule entry, does not delete works or drafts and never publishes. Afterwards call schedule_list or delegates_list to observe actual state.",
    parameters: { id: { type: "string", required: true, description: "Exact schedule entry id returned by schedule_list for the current account." } },
    output: {
      schema: {
        type: "object", additionalProperties: false,
        properties: {
          status: { type: "string", required: true },
          actionId: { type: "string" }, kind: { type: "string" }, title: { type: "string" },
          summary: { type: "string" }, expiresAt: { type: "string" }, currentStatus: { type: "string" },
        },
      },
      render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
    },
    async execute(args) { return await callHost("/v1/tasks/cancel", { id: args.id }); },
  }));
  ctx.tools.register(defineTool({
    name: "work_cards_list",
    host: "independent",
    description: "Read ordered card titles/ids/revisions for one work owned by the currently authorized MediaDesk creator account. Read-only; use returned workId/cardId before requesting a reorder.",
    parameters: { workId: { type: "string", required: true } },
    output: {
      schema: { type: "object", additionalProperties: true },
      render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
    },
    async execute(args) { return await callHost("/v1/works/cards", { workId: args.workId }); },
  }));
  ctx.tools.register(defineTool({
    name: "work_reorder_request",
    host: "independent",
    description: "Request to move one card in a work edition by swapping with the card delta positions away. Only creates a pending human confirmation; no document change until user explicitly clicks Confirm in MediaDesk. This changes page order only, not text/approval and never publishes. Afterwards call work_cards_list to observe order/revision.",
    parameters: {
      workId: { type: "string", required: true },
      edition: { type: "string", required: true, description: "xhs or x" },
      cardId: { type: "string", required: true },
      delta: { type: "integer", required: true, description: "Non-zero integer from -10 to 10; negative moves up, positive moves down." },
    },
    output: { schema: { type: "object", additionalProperties: true }, render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }] },
    async execute(args) { return await callHost("/v1/works/reorder", args); },
  }));
  ctx.tools.register(defineTool({
    name: "delegate_create_request",
    host: "independent",
    description: "Request to create and start one background story-candidate delegate in the currently authorized MediaDesk account. Only creates a pending human confirmation; nothing runs or incurs usage until the user explicitly confirms in MediaDesk's left pane. Confirmation starts official background generation; it does not publish or approve. Afterwards read delegates_list for actual status/candidate, and use pause/resume/revoke requests for control.",
    parameters: {
      draftId: { type: "string", required: true, description: "Non-empty draft/topic title, at most 120 characters, no control characters." },
      platform: { type: "string", required: true, description: "xiaohongshu or x" },
    },
    output: { schema: { type: "object", additionalProperties: true }, render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }] },
    async execute(args) { return await callHost("/v1/delegates/create", args); },
  }));
  ctx.tools.register(defineTool({
    name: "work_approve_request",
    host: "independent",
    description: "Request to approve one exact currently unapproved work-edition revision owned by the authorized MediaDesk account. Only creates a pending human confirmation; nothing changes until user explicitly clicks Confirm in MediaDesk. Approval marks the edition for author workflow only: it does not alter content, change revision or publish. Afterwards call work_cards_list to observe approval.",
    parameters: {
      workId: { type: "string", required: true }, edition: { type: "string", required: true, description: "xhs or x" },
      revision: { type: "integer", required: true, description: "Exact current revision from work_cards_list." },
    },
    output: { schema: { type: "object", additionalProperties: true }, render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }] },
    async execute(args) { return await callHost("/v1/works/approve", args); },
  }));
  ctx.tools.register(defineTool({
    name: "work_edit_body_request",
    host: "independent",
    description: "Request to replace the body copy of a Xiaohongshu work edition at an exact observed revision. Only creates a pending human confirmation showing the proposed new body; nothing changes until the user explicitly clicks Confirm in MediaDesk. Confirmation saves a new revision, resets approval to unapproved and never publishes; the exact text is bound into the one-time grant.",
    parameters: {
      workId: { type: "string", required: true }, edition: { type: "string", required: true, description: "xhs" },
      revision: { type: "integer", required: true }, text: { type: "string", required: true, description: "Trimmed non-empty Xiaohongshu body, at most 180 non-whitespace characters, no control characters." },
    },
    output: { schema: { type: "object", additionalProperties: true }, render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }] },
    async execute(args) { return await callHost("/v1/works/edit", args); },
  }));
  ctx.tools.register(defineTool({
    name: "work_edit_title_request",
    host: "independent",
    description: "Request to replace the title of a Xiaohongshu work edition at an exact observed revision. Only proposes a pending human confirmation showing the proposed title; nothing changes until explicit confirmation in MediaDesk. Confirmation saves a new revision and resets approval to unapproved without editing body/tags/cards or publishing.",
    parameters: {
      workId: { type: "string", required: true }, edition: { type: "string", required: true, description: "xhs" },
      revision: { type: "integer", required: true }, title: { type: "string", required: true, description: "Trimmed non-empty Xiaohongshu title, 1 to 40 characters." },
    },
    output: { schema: { type: "object", additionalProperties: true }, render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }] },
    async execute(args) { return await callHost("/v1/works/edit-title", args); },
  }));
  ctx.tools.register(defineTool({
    name: "work_edit_tags_request",
    host: "independent",
    description: "Request to replace Xiaohongshu topic tags at an exact observed revision with 1 to 8 trimmed tags of at most 24 characters each. Proposes human confirmation showing all tags; confirmation saves a new revision and resets approval without editing title/body/cards or publishing.",
    parameters: {
      workId: { type: "string", required: true }, edition: { type: "string", required: true, description: "xhs" },
      revision: { type: "integer", required: true }, tags: { type: "array", required: true, items: { type: "string" }, description: "1 to 8 trimmed topic names, at most 24 characters each, without leading # or control characters." },
    },
    output: { schema: { type: "object", additionalProperties: true }, render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }] },
    async execute(args) { return await callHost("/v1/works/edit-tags", args); },
  }));
  ctx.tools.register(defineTool({
    name: "work_import_delegate_request",
    host: "independent",
    description: "Request to write the exact candidateSummary of one completed background delegate into an existing Xiaohongshu work body at an observed revision. Only proposes human confirmation showing the complete candidate; no truncation, silent rewriting, auto-approval or publishing. Confirmation verifies the delegate is still completed with the same candidate summary, writes a new revision and resets approval.",
    parameters: {
      workId: { type: "string", required: true }, edition: { type: "string", required: true, description: "xhs" },
      revision: { type: "integer", required: true }, delegateId: { type: "string", required: true, description: "Exact id of a completed delegate from delegates_list." },
    },
    output: { schema: { type: "object", additionalProperties: true }, render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }] },
    async execute(args) { return await callHost("/v1/works/import-delegate", args); },
  }));
  ctx.tools.register(defineTool({
    name: "work_edit_card_caption_request",
    host: "independent",
    description: "Request to replace the caption of one existing Xiaohongshu card at an observed work revision and observed card id. Proposes a human confirmation showing card id, proposed caption, revision and consequences; saves a new revision only after confirmation, resets approval, preserves other cards/title/body/tags and never publishes.",
    parameters: {
      workId: { type: "string", required: true }, edition: { type: "string", required: true, description: "xhs" },
      revision: { type: "integer", required: true }, cardId: { type: "string", required: true }, caption: { type: "string", required: true, description: "Trimmed non-empty card caption accepted by the existing lesson constraints." },
    },
    output: { schema: { type: "object", additionalProperties: true }, render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }] },
    async execute(args) { return await callHost("/v1/works/edit-card-caption", args); },
  }));
  ctx.tools.register(defineTool({
    name: "work_edit_card_title_request",
    host: "independent",
    description: "Request to replace the title of one existing Xiaohongshu card at an observed work revision and exact observed card id. Human confirmation shows card id, proposed title and consequences; only confirmed manual edit can change even a locked card title. Saves a new revision, resets approval, preserves other cards and other fields, never publishes.",
    parameters: {
      workId: { type: "string", required: true }, edition: { type: "string", required: true, description: "xhs" },
      revision: { type: "integer", required: true }, cardId: { type: "string", required: true }, title: { type: "string", required: true, description: "Trimmed non-empty card title accepted by existing card lesson constraints." },
    },
    output: { schema: { type: "object", additionalProperties: true }, render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }] },
    async execute(args) { return await callHost("/v1/works/edit-card-title", args); },
  }));
  ctx.tools.register(defineTool({
    name: "story_generate",
    host: "independent",
    description: "Generate a complete structured Xiaohongshu + English X story draft candidate from the user's creative goal using MediaDesk's official background writer. Primary tool for writing a story, creating a complete draft, or generating 图文. It saves one reviewable candidate (not an approved work, never publishes) with title, body, tags and exactly four card title/captions. On success report the saved candidate title and tell the user to open 审阅候选 to create an unapproved draft. On failure report the actual returned reason; never fabricate a saved result or retry the identical call more than once.",
    guidance: {
      order: "MCP_SERVERS",
      text: "你是 MediaDesk 创作助手，不是泛用代码助手。用户要完整故事/图文草稿时，直接把目标整理成完整、自洽的创作需求（主题、角度、目标读者、风格；保留用户明确要求），调用一次 story_generate，随后根据真实工具结果回复。candidate_saved 表示已保存待审阅候选，不是已创建或已批准作品；引导点击界面底部“审阅候选”。若工具返回具体错误，可向用户说明真实原因，不要连续原样重试，不要谎称接口恢复或把手工 Markdown 说成已保存。要配图/绘图/代码画图时调用 illustration_render，让工具真正渲染并显示图片。",
    },
    parameters: {
      goal: { type: "string", required: true, description: "The user's creative goal or topic, from 1 to 500 characters. Include authorized context directly here when useful." },
    },
    output: {
      schema: {
        type: "object", additionalProperties: false,
        properties: {
          status: { type: "string", required: true },
          candidateId: { type: "string", required: true },
          title: { type: "string", required: true },
          reviewRequired: { type: "boolean", required: true },
        },
      },
      render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
    },
    async execute(args) {
      const goal = typeof args.goal === "string" ? args.goal.trim() : "";
      if (goal.length < 1 || goal.length > 500) throw new Error("goal must be 1 to 500 characters");
      return await callHost("/v1/story/generate", { goal }, 150_000);
    },
  }));
  registerIllustrationTool(ctx, defineTool, callHost);
  registerReadTools(ctx, defineTool, callHost);
}
