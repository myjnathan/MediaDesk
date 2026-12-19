// Deterministic, zero-LLM opening hook evaluator inspired by VideoHot's
// ~110-char (≈5s) hook window plus Solo SOP Day-3 "cut 20% fluff" discipline.
// No network, no Electron, no mutation: pure string scoring for the opening.

export const HOOK_WINDOW_CHARS = 110;

export type HookVerdict = "strong" | "moderate" | "weak";

export interface OpeningHookReport {
  preview: string;
  charCount: number;
  score: number;
  hasTensionSignal: boolean;
  hasGenericOpener: boolean;
  redundancyCount: number;
  suggestedCutPct: number;
  verdict: HookVerdict;
  suggestions: string[];
}

const TENSION_PATTERN =
  /\d+(?:\.\d+)?\s*(?:%|倍|万|千|元|块|天|小时|分钟|秒|条|个|字|年)|[?？]|(?:为什么|怎么|别再|千万别|真相|反常识|踩坑|不是[^，。]{1,12}而是|却|竟然|直接省|年费|免费|破圈|卡在)/;

const GENERIC_OPENER_PATTERN =
  /(?:众所周知|随着[^，。]{0,20}发展|在当今|大家好|今天我们来聊|毋庸置疑|近年来|总的来说|赋能|抓手|闭环)/;

const REDUNDANCY_PATTERN =
  /(?:其实|基本上|在一定程度上|不得不说|某种意义上|可以说|非常简单|大家知道|众所周知|的话|来进行)/g;

function stripNonProse(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/~~~[\s\S]*?~~~/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/https?:\/\/[^\s)]+/g, " ")
    .replace(/^#{1,6}\s+.*$/gm, "");
}

function firstNonWhitespace(text: string, limit: number): string {
  const out: string[] = [];
  for (const char of text) {
    if (/\s/.test(char)) continue;
    out.push(char);
    if (out.length >= limit) break;
  }
  return out.join("");
}

function emptyReport(): OpeningHookReport {
  return {
    preview: "",
    charCount: 0,
    score: 0,
    hasTensionSignal: false,
    hasGenericOpener: false,
    redundancyCount: 0,
    suggestedCutPct: 0,
    verdict: "weak",
    suggestions: ["正文为空：请先输入开头正文再评估钩子。"],
  };
}

export function evaluateOpeningHook(markdown: string): OpeningHookReport {
  const preview = firstNonWhitespace(stripNonProse(markdown), HOOK_WINDOW_CHARS);
  const charCount = preview.length;
  if (charCount === 0) return emptyReport();

  const hasTensionSignal = TENSION_PATTERN.test(preview);
  const hasGenericOpener = GENERIC_OPENER_PATTERN.test(preview);
  const redundancyCount = preview.match(REDUNDANCY_PATTERN)?.length ?? 0;
  const suggestedCutPct = Math.min(30, redundancyCount * 8 + (hasGenericOpener ? 10 : 0));

  let score = 60;
  if (hasTensionSignal) score += 25;
  if (charCount >= 40) score += 10;
  if (hasGenericOpener) score -= 25;
  score -= Math.min(25, redundancyCount * 8);
  score = Math.max(0, Math.min(100, score));

  const verdict: HookVerdict = score >= 70 ? "strong" : score >= 45 ? "moderate" : "weak";

  const suggestions: string[] = [];
  if (!hasTensionSignal) {
    suggestions.push("开头缺少数值/疑问/反差钩子：前 ~110 字（≈5 秒）内加入具体数字、价格或反常识结论。");
  }
  if (hasGenericOpener) {
    suggestions.push("检测到通用/AI 套话开场（大家好/随着…发展/众所周知/赋能/闭环），直接删去，首句切入冲突或结论。");
  }
  if (redundancyCount > 0) {
    suggestions.push(`发现 ${redundancyCount} 处冗余铺垫，建议删减约 ${suggestedCutPct}% 废话，向 20% 精剪目标靠拢。`);
  }
  if (suggestions.length === 0) {
    suggestions.push("开头钩子密度达标，保持前 110 字结论先行、数字具体、无套话。");
  }

  return {
    preview,
    charCount,
    score,
    hasTensionSignal,
    hasGenericOpener,
    redundancyCount,
    suggestedCutPct,
    verdict,
    suggestions,
  };
}
