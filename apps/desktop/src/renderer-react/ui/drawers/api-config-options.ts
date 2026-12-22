import type { LlmProbeResult, PiApiFormat } from "../../../shared/ipc-contract.ts";

export type Category = "" | "official" | "cn" | "aggregator" | "local";

export const API_FORMATS: Array<{ id: PiApiFormat; label: string }> = [
  { id: "openai-completions", label: "OpenAI Completions" },
  { id: "openai-responses", label: "OpenAI Responses" },
  { id: "anthropic-messages", label: "Anthropic Messages" },
  { id: "google-generative-ai", label: "Google Generative AI" },
];

export const CATEGORIES: Array<{ id: Category; label: string }> = [
  { id: "", label: "默认分类" }, { id: "official", label: "官方" }, { id: "cn", label: "国内" },
  { id: "aggregator", label: "聚合" }, { id: "local", label: "本地" },
];

export function probeText(result: LlmProbeResult): string {
  if (result.ok) {
    return `连接成功 · ${result.latencyMs}ms · 模型 ${result.model}`;
  }
  const detail = result.message ? ` · ${result.message}` : result.status ? ` · HTTP ${result.status}` : "";
  return `连接失败${detail}`;
}
