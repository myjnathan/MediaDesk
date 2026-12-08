// Local 话题标签库 domain: deterministic tag parsing, normalization, draft tag
// audit and least-recently-used rotation. No LLM, network, wall clock or
// randomness — callers inject `now`. Tag scanning reuses the typography
// protected-span mask so fenced/inline code, URLs, images, wiki-links, HTML
// and $math$ never leak hashtags.

import { buildProtectedMask } from "./typography-mask.ts";

export type HashtagPlatformProfileId = "xiaohongshu" | "x" | "wechat-mp";

export interface HashtagPlatformProfile {
  id: HashtagPlatformProfileId;
  label: string;
  /** Recommended minimum number of distinct tags for the platform. */
  minTags: number;
  /** Hard cap on distinct tags per set and the too-many threshold. */
  maxTags: number;
  /** Body length (without the leading #) past which a tag is too long. */
  maxTagLength: number;
}

export const HASHTAG_PROFILES: readonly HashtagPlatformProfile[] = [
  { id: "xiaohongshu", label: "小红书", minTags: 5, maxTags: 10, maxTagLength: 20 },
  { id: "x", label: "X", minTags: 1, maxTags: 30, maxTagLength: 30 },
  { id: "wechat-mp", label: "公众号", minTags: 3, maxTags: 10, maxTagLength: 20 },
];

const PROFILE_IDS = HASHTAG_PROFILES.map((profile) => profile.id);

function hashtagProfile(id: HashtagPlatformProfileId): HashtagPlatformProfile {
  return HASHTAG_PROFILES.find((profile) => profile.id === id) ?? HASHTAG_PROFILES[0]!;
}

export function isHashtagPlatformProfileId(value: unknown): value is HashtagPlatformProfileId {
  return typeof value === "string" && (PROFILE_IDS as readonly string[]).includes(value);
}

export interface HashtagSet {
  id: string;
  name: string;
  platform: HashtagPlatformProfileId;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface HashtagSetDraft {
  id?: string;
  name: string;
  platform: HashtagPlatformProfileId;
  tags: string[];
}

export type HashtagErrorCode =
  | "HASHTAG_INVALID_SET"
  | "HASHTAG_TAG_LIMIT"
  | "HASHTAG_NOT_FOUND";

export class HashtagError extends Error {
  readonly code: HashtagErrorCode;

  constructor(code: HashtagErrorCode, message: string) {
    super(`HashtagError: ${code}: ${message}`);
    this.name = "HashtagError";
    this.code = code;
  }
}

const HASH = new Set(["#", "＃"]);
const BODY_CHAR = /[\p{L}\p{N}_+-]/u;
const CANONICAL_TAG = /^#[\p{L}\p{N}_+-]+$/u;
const SET_NAME_MAX = 40;

interface HashtagOccurrence {
  /** Canonical half-width form, e.g. "#AI写作". */
  tag: string;
  body: string;
  width: "half" | "full";
  start: number;
  end: number;
}

function scanHashtagOccurrences(markdown: string): HashtagOccurrence[] {
  const mask = buildProtectedMask(markdown);
  const occurrences: HashtagOccurrence[] = [];
  let index = 0;
  while (index < markdown.length) {
    const char = markdown[index]!;
    if (!HASH.has(char) || mask[index]) {
      index += 1;
      continue;
    }
    let cursor = index + 1;
    let body = "";
    while (cursor < markdown.length && !mask[cursor] && BODY_CHAR.test(markdown[cursor]!)) {
      body += markdown[cursor];
      cursor += 1;
    }
    if (body.length > 0) {
      occurrences.push({
        tag: `#${body}`,
        body,
        width: char === "＃" ? "full" : "half",
        start: index,
        end: cursor,
      });
      index = cursor;
    } else {
      index += 1;
    }
  }
  return occurrences;
}

/** Canonical half-width `#tag`, or null when the value is not a single tag. */
export function normalizeHashtag(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  const body = trimmed.replace(/^[#＃]+/u, "").trim();
  if (body.length === 0) return null;
  const tag = `#${body}`;
  return CANONICAL_TAG.test(tag) ? tag : null;
}

/**
 * Distinct canonical tags in document order. Latin case-insensitive dedupe
 * (#OpenAI and #openAI collapse), CJK preserved, protected spans ignored.
 */
export function parseHashtags(markdown: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const occurrence of scanHashtagOccurrences(markdown)) {
    const key = occurrence.tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(occurrence.tag);
  }
  return tags;
}

export type HashtagAuditCode =
  | "duplicate-tag"
  | "width-variant"
  | "over-long-tag"
  | "too-few-tags"
  | "too-many-tags";

export interface HashtagAuditWarning {
  code: HashtagAuditCode;
  tag?: string;
  message: string;
}

export interface HashtagAuditReport {
  platform: HashtagPlatformProfileId;
  /** Total tag occurrences (duplicates counted). */
  total: number;
  /** Distinct canonical tags. */
  unique: number;
  tags: string[];
  min: number;
  max: number;
  counts: Record<HashtagAuditCode, number>;
  warnings: HashtagAuditWarning[];
  duplicateTags: string[];
  overLongTags: string[];
}

const AUDIT_CODES: readonly HashtagAuditCode[] = [
  "duplicate-tag",
  "width-variant",
  "over-long-tag",
  "too-few-tags",
  "too-many-tags",
];

/** Pure audit of a draft's tags against a platform profile. Never mutates. */
export function auditDraftTags(
  markdown: string,
  platform: HashtagPlatformProfileId,
): HashtagAuditReport {
  const profile = hashtagProfile(platform);
  const occurrences = scanHashtagOccurrences(markdown);
  const groups = new Map<string, HashtagOccurrence[]>();
  const order: string[] = [];
  for (const occurrence of occurrences) {
    const key = occurrence.tag.toLowerCase();
    const list = groups.get(key);
    if (list) list.push(occurrence);
    else {
      groups.set(key, [occurrence]);
      order.push(key);
    }
  }

  const counts = Object.fromEntries(AUDIT_CODES.map((code) => [code, 0])) as Record<
    HashtagAuditCode,
    number
  >;
  const warnings: HashtagAuditWarning[] = [];
  const duplicateTags: string[] = [];
  const overLongTags: string[] = [];
  const tags: string[] = [];

  for (const key of order) {
    const list = groups.get(key)!;
    const tag = list[0]!.tag;
    tags.push(tag);
    if (list.length > 1) {
      counts["duplicate-tag"] += 1;
      duplicateTags.push(tag);
      warnings.push({
        code: "duplicate-tag",
        tag,
        message: `重复标签 ${tag} 出现 ${list.length} 次`,
      });
    }
    if (new Set(list.map((occurrence) => occurrence.width)).size > 1) {
      counts["width-variant"] += 1;
      warnings.push({
        code: "width-variant",
        tag,
        message: `标签 ${tag} 混用了全角 ＃ 与半角 #`,
      });
    }
    if (list[0]!.body.length > profile.maxTagLength) {
      counts["over-long-tag"] += 1;
      overLongTags.push(tag);
      warnings.push({
        code: "over-long-tag",
        tag,
        message: `标签 ${tag} 超过 ${profile.maxTagLength} 字`,
      });
    }
  }

  const unique = tags.length;
  if (unique < profile.minTags) {
    counts["too-few-tags"] += 1;
    warnings.push({
      code: "too-few-tags",
      message: `标签数量 ${unique} 少于建议的 ${profile.minTags} 个`,
    });
  }
  if (unique > profile.maxTags) {
    counts["too-many-tags"] += 1;
    warnings.push({
      code: "too-many-tags",
      message: `标签数量 ${unique} 超过建议的 ${profile.maxTags} 个`,
    });
  }

  return {
    platform,
    total: occurrences.length,
    unique,
    tags,
    min: profile.minTags,
    max: profile.maxTags,
    counts,
    warnings,
    duplicateTags,
    overLongTags,
  };
}

export interface HashtagUsageMap {
  /** Lowercase canonical tag -> ISO timestamp it was last suggested. */
  [tagKey: string]: string;
}

export interface HashtagRotationResult {
  tags: string[];
  usage: HashtagUsageMap;
}

/** N least-recently-suggested tags, recording a fresh timestamp for each. */
export function pickRotation(
  set: { tags: readonly string[] },
  count: number,
  usage: HashtagUsageMap,
  now: Date,
): HashtagRotationResult {
  const requested = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  const ranked = set.tags
    .map((tag, index) => ({ tag, index, key: tag.toLowerCase(), used: usage[tag.toLowerCase()] }))
    .sort((left, right) => {
      const leftTime = left.used ? Date.parse(left.used) : Number.NEGATIVE_INFINITY;
      const rightTime = right.used ? Date.parse(right.used) : Number.NEGATIVE_INFINITY;
      if (leftTime !== rightTime) return leftTime - rightTime;
      return left.index - right.index;
    })
    .slice(0, Math.min(requested, set.tags.length));
  const nextUsage: HashtagUsageMap = { ...usage };
  const stamp = now.toISOString();
  for (const entry of ranked) nextUsage[entry.key] = stamp;
  return { tags: ranked.map((entry) => entry.tag), usage: nextUsage };
}

function splitTagTokens(value: string): string[] {
  return value.split(/[\s,，、]+/u).filter((token) => token.length > 0);
}

/** Normalize a user-entered set into a validated draft, throwing HashtagError. */
export function validateHashtagSetInput(value: unknown): HashtagSetDraft {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new HashtagError("HASHTAG_INVALID_SET", "hashtag set must be an object");
  }
  const record = value as Record<string, unknown>;
  const name = typeof record.name === "string" ? record.name.trim() : "";
  if (name.length === 0) throw new HashtagError("HASHTAG_INVALID_SET", "set name is required");
  if (name.length > SET_NAME_MAX) {
    throw new HashtagError("HASHTAG_INVALID_SET", `set name exceeds ${SET_NAME_MAX} characters`);
  }
  if (!isHashtagPlatformProfileId(record.platform)) {
    throw new HashtagError("HASHTAG_INVALID_SET", "unknown hashtag platform");
  }
  const profile = hashtagProfile(record.platform);
  if (!Array.isArray(record.tags)) {
    throw new HashtagError("HASHTAG_INVALID_SET", "tags must be an array");
  }
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const item of record.tags) {
    if (typeof item !== "string") {
      throw new HashtagError("HASHTAG_INVALID_SET", "each tag must be a string");
    }
    for (const token of splitTagTokens(item)) {
      const tag = normalizeHashtag(token);
      if (!tag) throw new HashtagError("HASHTAG_INVALID_SET", `invalid hashtag: ${token}`);
      const key = tag.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      tags.push(tag);
    }
  }
  if (tags.length === 0) {
    throw new HashtagError("HASHTAG_INVALID_SET", "at least one hashtag is required");
  }
  if (tags.length > profile.maxTags) {
    throw new HashtagError(
      "HASHTAG_TAG_LIMIT",
      `at most ${profile.maxTags} hashtags are allowed for ${profile.label}`,
    );
  }
  if (record.id !== undefined && (typeof record.id !== "string" || record.id.trim().length === 0)) {
    throw new HashtagError("HASHTAG_INVALID_SET", "id must be a non-empty string");
  }
  const draft: HashtagSetDraft = { name, platform: record.platform, tags };
  if (typeof record.id === "string") draft.id = record.id.trim();
  return draft;
}

/** Remove every occurrence of the given tags from the draft body. */
export function removeHashtags(markdown: string, tags: readonly string[]): string {
  const wanted = new Set(tags.map((tag) => tag.toLowerCase()));
  const occurrences = scanHashtagOccurrences(markdown);
  if (occurrences.length === 0) return markdown;
  let output = "";
  let cursor = 0;
  let removed = 0;
  for (const occurrence of occurrences) {
    if (!wanted.has(occurrence.tag.toLowerCase())) continue;
    output += markdown.slice(cursor, occurrence.start);
    cursor = occurrence.end;
    if (markdown[cursor] === " ") cursor += 1;
    removed += 1;
  }
  // No-op when none of the requested tags are present: never touch whitespace.
  if (removed === 0) return markdown;
  output += markdown.slice(cursor);
  return output.replace(/\n{3,}/g, "\n\n").trimEnd();
}
