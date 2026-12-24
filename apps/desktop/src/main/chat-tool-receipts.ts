import type { DshChatArtifact } from "../shared/dsh-chat.ts";

export interface ProjectedToolResult {
  readonly text: string;
  readonly status: "completed" | "failed";
  readonly artifact?: DshChatArtifact;
}

const MAX_MESSAGE = 500;

function bounded(value: string): string {
  const visible = Array.from(value).map(char => {
    const code = char.codePointAt(0)!;
    return code < 32 || code === 127 || code === 8232 || code === 8233 ? " " : char;
  }).join("").trim();
  return Array.from(visible).slice(0, MAX_MESSAGE).join("");
}

function parseObject(output: string): Record<string, unknown> | null {
  const trimmed = output.trim();
  if (!trimmed) return null;
  for (const candidate of [trimmed, trimmed.slice(trimmed.indexOf("{"), trimmed.lastIndexOf("}") + 1)]) {
    if (!candidate.startsWith("{")) continue;
    try {
      const value: unknown = JSON.parse(candidate);
      if (typeof value === "object" && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
    } catch { /* an upstream error may be plain text; never echo it for story writes */ }
  }
  return null;
}

function storyResult(failed: boolean, output: string): ProjectedToolResult | null {
  const payload = parseObject(output);
  if (!failed && payload?.status === "candidate_saved") {
    if (payload.reviewRequired === true && typeof payload.candidateId === "string" && /^[a-f0-9]{64}$/.test(payload.candidateId)
      && typeof payload.title === "string" && bounded(payload.title)) {
      const title = bounded(payload.title);
      return { status: "completed", text: `已保存待审阅候选「${title}」。点击底部“审阅候选”查看全文，再由你决定是否新建未批准草稿。` };
    }
    return { status: "failed", text: "故事工具未返回可审阅的已保存候选，宿主未确认任何候选写入。" };
  }
  if (failed && payload?.error === "STORY_MODEL_ABSTAINED" && typeof payload.message === "string") {
    const reason = bounded(payload.message);
    if (reason) {
      return { status: "failed", text: reason.startsWith("模型未生成候选：") ? reason : `模型未生成候选：${reason}` };
    }
  }
  if (failed && payload?.error === "STORY_CANDIDATE_INVALID" && typeof payload.message === "string") {
    const reason = bounded(payload.message);
    if (reason) return { status: "failed", text: `未保存候选：${reason}` };
  }
  if (failed) return { status: "failed", text: "故事生成未完成，宿主未确认候选保存。" };
  return { status: "failed", text: "故事工具未返回可审阅的已保存候选，宿主未确认任何候选写入。" };
}

/** Deterministic host receipt from a tool event; model prose never determines save/approval state. */
export function projectToolResult(name: string | undefined, failed: boolean, rawOutput: string, artifact?: DshChatArtifact): ProjectedToolResult {
  if (name === "story_generate") return storyResult(failed, rawOutput)!;
  if (name === "illustration_render" || name === "image_draw") {
    if (!failed && artifact) return { status: "completed", text: `已生成「${artifact.title}」`, artifact };
    return { status: "failed", text: failed ? bounded(rawOutput) || "图片未能显示，请重试。" : "图片未能显示，请重试。" };
  }
  if (failed) return { status: "failed", text: bounded(rawOutput) || "工具执行失败" };
  return { status: "completed", text: "已完成" };
}
