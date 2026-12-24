import { createBilingualDocument } from "./bilingual-editions.ts";
import type { StructuredCandidateEnvelope } from "./structured-candidate.ts";
import type { BilingualDocument } from "../shared/bilingual.ts";

const ACCENTS = ["#9FB7B2", "#C0A9A0", "#A7B3CF", "#C7BA91"];
const X_PLACEHOLDER = "Draft created from a reviewed MediaDesk candidate. Add the English edition before approval.";

/** Builds an editable local draft with explicit placeholder card art; no save, approval or publish occurs here. */
export function createDraftDocumentFromCandidate(envelope: StructuredCandidateEnvelope, now = new Date()): BilingualDocument {
  const payload = envelope.payload;
  const pages = payload.cards.map((card, index) => ({
    ...card,
    layers: [
      ["r", "#F4F1E8", 0, 0, 1000, 1000],
      ["r", ACCENTS[index]!, 100, 170 + index * 12, 800, 36],
      ["r", "#5D6D69", 100, 310, 420 + index * 40, 22],
      ["r", "#899895", 100, 415, 620 - index * 30, 16],
      ["r", "#B7C1BD", 100, 520, 500, 16],
      ["r", ACCENTS[index]!, 780, 790, 120, 120 + index * 10],
    ] as (string | number)[][],
  }));
  const notice = [
    "由后台候选新建的可编辑草稿；图卡使用明确标注的草稿版式，尚未配图，不代表可发布成品。",
    `候选 ${envelope.candidateId}；账号 ${envelope.accountId}；模型 ${envelope.provenance.modelAlias}；来源 ${envelope.sourceDigest}；${envelope.provenance.usage ? `精确用量 输入 ${envelope.provenance.usage.inputTokens ?? "未报告"}（缓存命中 ${envelope.provenance.usage.cacheReadTokens ?? "未报告"}／缓存写入 ${envelope.provenance.usage.cacheWriteTokens ?? "未报告"}）／输出 ${envelope.provenance.usage.outputTokens ?? "未报告"}／总量 ${envelope.provenance.usage.totalTokens ?? "未报告"}` : "精确用量未报告（不估算）"}。`,
    "请先审阅并替换图卡、校对文案，再批准；不自动发布。",
  ].join("\n");
  return createBilingualDocument({
    xhs: { title: payload.title, body: payload.body, tags: [...payload.tags], pages },
    x: { text: X_PLACEHOLDER, posts: [X_PLACEHOLDER] },
  }, { goal: `由后台候选新建：${payload.title}`, notice }, now);
}
