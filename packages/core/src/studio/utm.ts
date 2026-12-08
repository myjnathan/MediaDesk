// Local UTM link tagging. Before a Draft-First push/copy the outbound payload's
// http(s) links get utm_source/utm_medium (+ campaign/term/content) appended,
// merging any existing query parameters and preserving fragments. Image syntax,
// asset://, relative, mailto:, tel: and pure #anchor targets are never touched,
// and the stored draft is never mutated — tagging only ever produces a copy.
// No network access and no clock reads happen here.
import { DRAFT_TARGETS, type DraftTargetPlatform } from "./draft-first.ts";

export interface UtmTaggingConfig {
  source: string;
  medium: string;
  campaign?: string;
  term?: string;
  content?: string;
}

export interface UtmPreset extends UtmTaggingConfig {
  platform: DraftTargetPlatform;
  enabled: boolean;
  campaign: string;
  term: string;
  content: string;
  updatedAt?: string;
}

export type UtmWarningCode = "MALFORMED_URL";

export interface UtmWarning {
  code: UtmWarningCode;
  url: string;
  message: string;
}

export interface UtmLinkChange {
  label: string;
  before: string;
  after: string;
}

export interface UtmTaggingResult {
  markdown: string;
  links: UtmLinkChange[];
  taggedUrls: string[];
  warnings: UtmWarning[];
}

export type UtmValidation =
  | { ok: true; preset: UtmPreset }
  | { ok: false; code: "UTM_INVALID_CONFIG"; platform?: DraftTargetPlatform; message: string };

const DEFAULT_MEDIUM = "social";

const DEFAULT_UTM_PRESETS: Record<DraftTargetPlatform, UtmPreset> = Object.fromEntries(
  DRAFT_TARGETS.map((platform) => [
    platform,
    {
      platform,
      enabled: false,
      source: platform,
      medium: DEFAULT_MEDIUM,
      campaign: "",
      term: "",
      content: "",
    },
  ]),
) as Record<DraftTargetPlatform, UtmPreset>;

export function defaultUtmPreset(platform: DraftTargetPlatform): UtmPreset {
  return { ...DEFAULT_UTM_PRESETS[platform] };
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function applyUtm(
  rawUrl: string,
  config: UtmTaggingConfig,
): { url: string; warning?: UtmWarning } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return {
      url: rawUrl,
      warning: {
        code: "MALFORMED_URL",
        url: rawUrl,
        message: `无法解析的链接：${rawUrl}`,
      },
    };
  }
  parsed.searchParams.set("utm_source", config.source);
  parsed.searchParams.set("utm_medium", config.medium);
  const optional: Array<[string, string | undefined]> = [
    ["utm_campaign", config.campaign],
    ["utm_term", config.term],
    ["utm_content", config.content],
  ];
  for (const [key, value] of optional) {
    if (typeof value === "string" && value.length > 0) parsed.searchParams.set(key, value);
    else parsed.searchParams.delete(key);
  }
  return { url: parsed.toString() };
}

// [label](url) markdown links and images, then bare http(s) URLs. Images are
// captured so their asset targets stay untouched.
const LINK_TOKEN = /(!?)\[([^\]]*)\]\(([^()\s]*)\)|(https?:\/\/[^\s)\]>"'<>，。；、]+)/g;

export function tagLinksForPlatform(
  markdown: string,
  config: UtmTaggingConfig,
): UtmTaggingResult {
  const links: UtmLinkChange[] = [];
  const taggedUrls: string[] = [];
  const warnings: UtmWarning[] = [];
  const token = new RegExp(LINK_TOKEN.source, "g");
  let output = "";
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = token.exec(markdown)) !== null) {
    const whole = match[0];
    const isImage = match[1] === "!";
    const label = match[2] ?? "";
    const url = match[4] ?? match[3] ?? "";
    output += markdown.slice(lastIndex, match.index);
    lastIndex = match.index + whole.length;
    if (isImage || !isHttpUrl(url)) {
      output += whole;
      continue;
    }
    const tagged = applyUtm(url, config);
    if (tagged.warning) {
      warnings.push(tagged.warning);
      output += whole;
      continue;
    }
    if (tagged.url === url) {
      output += whole;
      continue;
    }
    links.push({ label: label.length > 0 ? label : url, before: url, after: tagged.url });
    if (!taggedUrls.includes(tagged.url)) taggedUrls.push(tagged.url);
    output += match[4] !== undefined ? tagged.url : `[${label}](${tagged.url})`;
  }
  output += markdown.slice(lastIndex);
  return { markdown: output, links, taggedUrls, warnings };
}

function readOptionalField(value: unknown): string | null {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : null;
}

export function validateUtmPreset(input: {
  platform?: unknown;
  enabled?: unknown;
  source?: unknown;
  medium?: unknown;
  campaign?: unknown;
  term?: unknown;
  content?: unknown;
  updatedAt?: unknown;
}): UtmValidation {
  const platform = input.platform;
  if (typeof platform !== "string" || !(DRAFT_TARGETS as readonly string[]).includes(platform)) {
    return {
      ok: false,
      code: "UTM_INVALID_CONFIG",
      message: `未知平台：${String(platform)}`,
    };
  }
  const typed = platform as DraftTargetPlatform;
  const enabled = input.enabled === undefined ? false : input.enabled;
  if (typeof enabled !== "boolean") {
    return { ok: false, code: "UTM_INVALID_CONFIG", platform: typed, message: "enabled 必须是布尔值" };
  }
  const source = readOptionalField(input.source);
  const medium = readOptionalField(input.medium);
  const campaign = readOptionalField(input.campaign);
  const term = readOptionalField(input.term);
  const content = readOptionalField(input.content);
  if (source === null || medium === null || campaign === null || term === null || content === null) {
    return {
      ok: false,
      code: "UTM_INVALID_CONFIG",
      platform: typed,
      message: "UTM 字段必须是字符串",
    };
  }
  if (enabled && (source.trim().length === 0 || medium.trim().length === 0)) {
    return {
      ok: false,
      code: "UTM_INVALID_CONFIG",
      platform: typed,
      message: "启用追踪时 utm_source 与 utm_medium 不能为空",
    };
  }
  const preset: UtmPreset = {
    platform: typed,
    enabled,
    source,
    medium,
    campaign,
    term,
    content,
  };
  if (typeof input.updatedAt === "string") preset.updatedAt = input.updatedAt;
  return { ok: true, preset };
}
