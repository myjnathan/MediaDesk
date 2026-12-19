// Registers the "chat-reply" subagent with the same 8-layer harness system
// prompt and output normalizer as PiAgentRuntime. No electron imports.

import type { MediaDeskRuntime } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import type { StorageDriver } from "../../../../packages/core/src/storage/storage-driver.ts";
import { buildHarnessSystemPrompt } from "../../../../packages/core/src/agent/harness-prompt.ts";
import { readCreatorProfile } from "../../../../packages/core/src/agent/creator-profile.ts";
import { normalizeAssistantReply } from "../../../../packages/core/src/agent/output-normalizer.ts";
import type { LlmClient } from "../core/briefing-engine.ts";
import type { ChatHistoryTurn } from "../core/chat-prompt.ts";
import type { LocalCredentialVault } from "../vault/credential-vault.ts";
import type { DesktopIpcDependencies } from "./ipc-types.ts";
import { buildWorkspaceSummary } from "./agent-workspace-summary.ts";
import { isRecord } from "./ipc-result.ts";
import { mapLlmError, readLlmSettings, STUDIO_STYLE_KEY } from "./studio-support.ts";

function normalizeAssistantMarkdown(raw: string): string {
  return normalizeAssistantReply(raw).reply;
}

function settled<T>(result: PromiseSettledResult<T>, fallback: T): T {
  return result.status === "fulfilled" ? result.value : fallback;
}

function readHistory(input: unknown): ChatHistoryTurn[] {
  const history: ChatHistoryTurn[] = [];
  if (!isRecord(input) || !Array.isArray(input.history)) return history;
  for (const turn of input.history) {
    const validRole = isRecord(turn) && (turn.role === "user" || turn.role === "assistant");
    if (validRole && typeof turn.content === "string" && turn.content.trim().length > 0) {
      history.push({ role: turn.role as "user" | "assistant", content: turn.content });
    }
  }
  return history;
}

async function readStyle(storage: StorageDriver): Promise<string> {
  try {
    return (await storage.readText(STUDIO_STYLE_KEY)) ?? "";
  } catch (error) {
    console.warn("STYLE.md could not be read for chat-reply.", error);
    return "";
  }
}

export function registerUnifiedChatSubagent(deps: {
  runtime: MediaDeskRuntime;
  vault: LocalCredentialVault;
  storage: StorageDriver;
  llmClient: LlmClient;
}): void {
  const { runtime, vault, storage, llmClient } = deps;
  runtime.subagents.register("chat-reply", async (input) => {
    const message = isRecord(input) && typeof input.message === "string" ? input.message.trim() : "";
    if (message.length === 0) return { reply: "请输入你想咨询的内容。" };
    const settings = readLlmSettings(vault);
    if (!settings || settings.model.trim().length === 0) {
      return { reply: "请先在「账号 → BYOK LLM 配置」填入 API Key 与模型" };
    }
    const styleMarkdown = await readStyle(storage);
    const summaryDeps = { runtime, vault, storage } as DesktopIpcDependencies;
    const [briefings, snapshots, profile, summary] = await Promise.allSettled([
      runtime.listBriefings(),
      runtime.listSnapshots(),
      readCreatorProfile(storage),
      buildWorkspaceSummary(summaryDeps, new Date()),
    ]);
    const briefingLines = settled(briefings, []).map(
      (item, index) => `${index + 1}. [${item.generatedAt}] ${item.summary}`,
    );
    const snapshotLines = settled(snapshots, []).map(
      (item, index) =>
        `${index + 1}. ${item.platform} | 账号: ${item.accountName ?? ""} | 粉丝: ${item.followers ?? 0} | 近7日浏览: ${item.viewsLast7d ?? 0}`,
    );
    const sections: string[] = [
      buildHarnessSystemPrompt({
        styleMarkdown,
        creatorProfile: settled(profile, null),
        workspaceSummary: settled(summary, undefined),
        userMessage: message,
        cliAvailable: false,
      }),
    ];
    if (briefingLines.length > 0) sections.push(["## 最近简报", ...briefingLines].join("\n"));
    if (snapshotLines.length > 0) sections.push(["## 账号快照", ...snapshotLines].join("\n"));
    const systemPrompt = sections.join("\n\n");
    const history = readHistory(input);
    const historySection =
      history.length > 0
        ? `## 对话历史\n${history.map((turn) => `${turn.role === "user" ? "用户" : "助手"}：${turn.content}`).join("\n")}\n\n`
        : "";
    const prompt = `${systemPrompt}\n\n${historySection}## 用户消息\n${message}`;
    const config = {
      apiKey: settings.apiKey,
      model: settings.model,
      baseUrl: settings.baseUrl.length > 0 ? settings.baseUrl : undefined,
      temperature: settings.temperature,
      maxTokens: 4096,
      timeoutMs: 60000,
    };
    try {
      const raw = llmClient.completeChat
        ? await llmClient.completeChat(
            [
              { role: "system", content: systemPrompt },
              ...history.map((turn) => ({ role: turn.role, content: turn.content })),
              { role: "user", content: message },
            ],
            config,
          )
        : await llmClient.complete(prompt, config);      return { reply: normalizeAssistantMarkdown(raw) };
    } catch (error) {
      const failure = mapLlmError(error);
      return {
        reply: `【${failure.code}】${failure.message ?? "LLM 请求失败，请检查 Base URL、模型与网络后重试。"}`,
      };
    }
  });
}
