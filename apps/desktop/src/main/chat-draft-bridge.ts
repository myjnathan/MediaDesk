import { creatorTurn } from "./creator-tools.ts";
import { generateStudioText } from "./studio-generation.ts";
// Main-process half of the chat → Workshop draft bridge. Generates real
// Markdown content for an explicit creation request, appends a new local draft
// with an initial revision snapshot, and never touches existing drafts, pushes
// or publishes.

import type { BriefingByokConfig } from "../core/briefing-engine.ts";
import {
  buildDraftCreateMessages,
  classifyChatDraftIntent,
  flattenChatMessages,
  parseGeneratedDraft,
} from "../../../../packages/core/src/agent/chat-draft-bridge.ts";
import { buildStyleSection, type EditHistoryTurn } from "../../../../packages/core/src/studio/edit-session.ts";
import type { IpcResult, StudioEditResponse } from "../shared/ipc-contract.ts";
import {
  STUDIO_STYLE_KEY,
  fail,
  mapLlmError,
  ok,
  readLlmSettings,
  type StudioInputContext,
} from "./studio-support.ts";

export interface ChatDraftCreateInput {
  message: string;
  history: EditHistoryTurn[];
}

export async function createDraftFromChat(
  context: StudioInputContext,
  input: ChatDraftCreateInput,
): Promise<IpcResult<StudioEditResponse>> {
  const settings = readLlmSettings(context.vault);
  if (!settings) return fail("MISSING_API_KEY");
  if (settings.model.trim().length === 0) return fail("INVALID_LLM_CONFIG");

  let styleMarkdown = "";
  if (context.storage) {
    styleMarkdown = (await context.storage.readText(STUDIO_STYLE_KEY)) ?? "";
  }
  const intent = classifyChatDraftIntent(input.message);
  const topic = intent.kind === "create" ? intent.topic : "";
  const platform = intent.kind === "create" ? intent.platform : null;
  const messages = buildDraftCreateMessages({
    message: input.message,
    topic,
    platform,
    styleMarkdown: buildStyleSection(styleMarkdown),
    history: input.history,
  });
  const config: BriefingByokConfig = {
    apiKey: settings.apiKey,
    model: settings.model,
    baseUrl: settings.baseUrl.length > 0 ? settings.baseUrl : undefined,
    ...(settings.apiFormat ? { apiFormat: settings.apiFormat } : {}),
    ...(settings.customHeaders ? { headers: settings.customHeaders } : {}),
    temperature: settings.temperature,
  };

  let completion: string;
  let notice = "";
  try {
    const output = await generateStudioText(context.runtime, async signal => {
      const extra = await creatorTurn(context, input.message, platform ?? "", signal);
      signal.throwIfAborted();
      notice = extra.notice;
      messages[0]!.content += extra.context;
      return context.llmClient.completeChat
        ? context.llmClient.completeChat(messages, config)
        : context.llmClient.complete(flattenChatMessages(messages), config);
    });
    if (output === null) return fail("EDIT_FAILED", "已停止生成。");
    completion = output;
  } catch (error) {
    const failure = mapLlmError(error);
    return fail(failure.code, failure.message);
  }

  const parsed = parseGeneratedDraft(completion, topic || undefined);
  if (!parsed) return fail("EDIT_FAILED");

  try {
    const draft = await context.runtime.createDraft({
      title: parsed.title,
      markdown: parsed.markdown,
    });
    if (context.history) {
      await context.history.capture({
        draftId: draft.id,
        title: draft.title,
        markdown: draft.markdown,
        source: "manual-save",
      });
    }
    return ok<StudioEditResponse>({
      draftId: draft.id,
      content: draft.markdown,
      title: draft.title,
      canUndo: false,
      canRedo: false,
      created: true,
      reply: "初稿已写好。你可以直接编辑，也可以告诉我哪里需要调整。" + notice,
    });
  } catch (error) {
    console.warn("Chat draft creation could not be persisted.", error);
    return fail("EDIT_FAILED");
  }
}
