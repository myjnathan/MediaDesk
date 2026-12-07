import type { DraftTargetPlatform } from "./draft-first.ts";
import { scanMarkdownImages } from "./images.ts";
import { countChars, parseMarkdown, plainText } from "./markdown.ts";

export type GuardrailSeverity = "block" | "warn";

export type GuardrailCode =
  | "SENSITIVE_WORD"
  | "EXTERNAL_LINK"
  | "LINK_INVALID"
  | "TITLE_TOO_LONG"
  | "BODY_TOO_LONG"
  | "CARD_ASPECT_RATIO"
  | "IMAGE_UNRESOLVED";

export interface GuardrailFinding {
  code: GuardrailCode;
  severity: GuardrailSeverity;
  message: string;
  term?: string;
  offset?: number;
  url?: string;
  limit?: number;
  actual?: number;
}

export interface GuardrailCardPage {
  width: number;
  height: number;
}

export interface GuardrailInput {
  title?: string;
  markdown: string;
  platform: DraftTargetPlatform;
  cardPages?: GuardrailCardPage[];
}

export interface GuardrailReport {
  platform: DraftTargetPlatform;
  ok: boolean;
  findings: GuardrailFinding[];
  counts: { block: number; warn: number };
}

export interface SensitiveTerm {
  term: string;
  severity: GuardrailSeverity;
}

export const SENSITIVE_TERMS: readonly SensitiveTerm[] = [
  { term: "最好", severity: "warn" },
  { term: "第一", severity: "warn" },
  { term: "国家级", severity: "warn" },
  { term: "顶级", severity: "warn" },
  { term: "唯一", severity: "warn" },
  { term: "绝对", severity: "warn" },
  { term: "治愈", severity: "block" },
  { term: "根治", severity: "block" },
  { term: "包治百病", severity: "block" },
  { term: "纯天然", severity: "block" },
  { term: "稳赚", severity: "block" },
  { term: "保本", severity: "block" },
  { term: "零风险", severity: "block" },
  { term: "加微信", severity: "block" },
  { term: "扫码加好友", severity: "block" },
  { term: "私信我", severity: "block" },
  { term: "点击链接", severity: "block" },
];

export const PLATFORM_LIMITS: Record<DraftTargetPlatform, { title: number; body: number }> = {
  "wechat-mp": { title: 64, body: 20000 },
  xiaohongshu: { title: 20, body: 1000 },
  douyin: { title: 55, body: 1000 },
  "wechat-channels": { title: 30, body: 1000 },
  sspai: { title: 40, body: 20000 },
  woshipm: { title: 40, body: 20000 },
  uisdc: { title: 60, body: 20000 },
  x: { title: 280, body: 25000 },
};

export const LINK_POLICY: Record<DraftTargetPlatform, { allow: readonly string[] }> = {
  "wechat-mp": { allow: ["mp.weixin.qq.com"] },
  xiaohongshu: { allow: [] },
  douyin: { allow: [] },
  "wechat-channels": { allow: ["channels.weixin.qq.com", "weixin.qq.com"] },
  sspai: { allow: ["sspai.com"] },
  woshipm: { allow: ["woshipm.com"] },
  uisdc: { allow: ["uisdc.com"] },
  x: { allow: ["x.com", "twitter.com"] },
};

const MAX_SENSITIVE_FINDINGS = 50;
const URL_PATTERN = /https?:\/\/[^\s)\]>"'<>，。；、]*/g;

function hostAllowed(hostname: string, allow: readonly string[]): boolean {
  return allow.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
}

export function runGuardrail(input: GuardrailInput): GuardrailReport {
  const findings: GuardrailFinding[] = [];
  const { markdown } = input;

  for (const entry of SENSITIVE_TERMS) {
    let offset = markdown.indexOf(entry.term);
    while (offset >= 0 && findings.length < MAX_SENSITIVE_FINDINGS) {
      findings.push({
        code: "SENSITIVE_WORD",
        severity: entry.severity,
        message: `包含敏感词：${entry.term}`,
        term: entry.term,
        offset,
      });
      offset = markdown.indexOf(entry.term, offset + entry.term.length);
    }
    if (findings.length >= MAX_SENSITIVE_FINDINGS) break;
  }

  const allow = LINK_POLICY[input.platform].allow;
  for (const match of markdown.matchAll(URL_PATTERN)) {
    const url = match[0]!;
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      findings.push({
        code: "LINK_INVALID",
        severity: "block",
        message: `链接无法解析：${url}`,
        url,
      });
      continue;
    }
    if (!hostAllowed(parsed.hostname, allow)) {
      findings.push({
        code: "EXTERNAL_LINK",
        severity: "block",
        message: `外链不在平台白名单：${url}`,
        url,
      });
    }
  }

  const limits = PLATFORM_LIMITS[input.platform];
  const titleLength = countChars((input.title ?? "").trim());
  if (titleLength > limits.title) {
    findings.push({
      code: "TITLE_TOO_LONG",
      severity: "block",
      message: `标题超出平台字数上限（${limits.title}）`,
      limit: limits.title,
      actual: titleLength,
    });
  }
  const bodyLength = countChars(plainText(parseMarkdown(markdown)).trim());
  if (bodyLength > limits.body) {
    findings.push({
      code: "BODY_TOO_LONG",
      severity: "block",
      message: `正文超出平台字数上限（${limits.body}）`,
      limit: limits.body,
      actual: bodyLength,
    });
  }

  if (input.cardPages) {
    input.cardPages.forEach((page, index) => {
      const valid = page.width > 0 && page.width * 4 === page.height * 3;
      if (!valid) {
        findings.push({
          code: "CARD_ASPECT_RATIO",
          severity: "block",
          message: `卡片第 ${index + 1} 页不是 3:4 比例。`,
        });
      }
    });
  }

  for (const image of scanMarkdownImages(markdown)) {
    if (image.resolved) continue;
    findings.push({
      code: "IMAGE_UNRESOLVED",
      severity: "warn",
      message: "检测到本地或非 HTTPS 图片，粘贴到公众号后需手动拖入或配置图床",
      url: image.src,
    });
  }

  const counts = {
    block: findings.filter((finding) => finding.severity === "block").length,
    warn: findings.filter((finding) => finding.severity === "warn").length,
  };
  return {
    platform: input.platform,
    ok: counts.block === 0,
    findings,
    counts,
  };
}
