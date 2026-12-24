import { createHash } from "node:crypto";
import { CREATOR_ACCOUNT_ID_PATTERN } from "../shared/creator-account.ts";

const MAX_CANDIDATE_SOURCE_LENGTH = 32_768;

export type CandidateIssueCode =
  | "too_large" | "invalid_json" | "invalid_root" | "unexpected_schema" | "unexpected_field"
  | "invalid_type" | "invalid_text" | "title_too_long" | "body_too_long"
  | "invalid_tag_count" | "invalid_tag" | "invalid_card_count" | "invalid_card_text"
  | "cards_text_too_long" | "invalid_provenance" | "invalid_usage";

export interface CandidateIssue {
  readonly path: string;
  readonly code: CandidateIssueCode;
  readonly message: string;
}

export interface CandidateCardCopy {
  readonly title: string;
  readonly caption: string;
}

/** Canonical persisted copy only; provenance and stable candidateId belong to the envelope. */
export interface CandidateDraftPayload {
  readonly title: string;
  readonly body: string;
  readonly tags: readonly string[];
  readonly cards: readonly CandidateCardCopy[];
}

export type StructuredCandidateResult =
  | { readonly ok: true; readonly payload: CandidateDraftPayload; readonly sourceDigest: string }
  | { readonly ok: false; readonly issues: readonly CandidateIssue[] };

export interface CandidateUsage {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly totalTokens?: number;
  readonly cacheReadTokens?: number;
  readonly cacheWriteTokens?: number;
}

export interface CandidateProvenance {
  readonly runtime: "official-dsh";
  readonly modelAlias: string;
  readonly usage?: CandidateUsage;
}

export interface CandidateEnvelopeInput {
  readonly raw: string;
  readonly delegateId: string;
  readonly accountId: string;
  readonly createdAt: string;
  readonly provenance: CandidateProvenance;
}

export interface StructuredCandidateEnvelope {
  readonly schemaVersion: 1;
  readonly candidateId: string;
  readonly delegateId: string;
  readonly accountId: string;
  readonly createdAt: string;
  readonly status: "ready";
  readonly payload: CandidateDraftPayload;
  readonly sourceDigest: string;
  readonly provenance: CandidateProvenance;
}

export type CandidateEnvelopeResult =
  | { readonly ok: true; readonly envelope: StructuredCandidateEnvelope }
  | { readonly ok: false; readonly issues: readonly CandidateIssue[] };

const ROOT_KEYS = ["title", "body", "tags", "cards"] as const;
const CJK = /[㐀-鿿]/;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function codePoints(value: string): number {
  return Array.from(value).length;
}

function forbiddenLineBreak(character: number): boolean {
  return character < 32 || character === 127 || character === 8232 || character === 8233;
}

function singleLine(value: string): boolean {
  return Array.from(value).every(character => !forbiddenLineBreak(character.codePointAt(0)!));
}

function issue(path: string, code: CandidateIssueCode, message: string): CandidateIssue {
  return { path, code, message };
}

/** Parses only a complete JSON object; prose, fences and partial objects are not guessed or repaired. */
export function parseStructuredCandidate(raw: string): StructuredCandidateResult {
  if (typeof raw !== "string" || raw.length > MAX_CANDIDATE_SOURCE_LENGTH) {
    return { ok: false, issues: [issue("$", "too_large", `候选原文不能超过 ${MAX_CANDIDATE_SOURCE_LENGTH} 个 UTF-16 单元。`)] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.trim());
  } catch {
    return { ok: false, issues: [issue("$", "invalid_json", "候选必须是单一合法 JSON 对象，不带说明、代码栅栏或截断内容。")] };
  }
  if (!record(parsed)) return { ok: false, issues: [issue("$", "invalid_root", "候选根必须是 JSON 对象。")] };
  const issues: CandidateIssue[] = [];
  if ("schemaVersion" in parsed) issues.push(issue("schemaVersion", "unexpected_schema", "模型输出只包含候选内容；schemaVersion 由宿主封装，不能覆盖。"));
  for (const key of Object.keys(parsed)) {
    if (!(ROOT_KEYS as readonly string[]).includes(key)) issues.push(issue(key, "unexpected_field", "候选包含契约外的字段。"));
  }

  const title = parsed.title;
  if (typeof title !== "string") issues.push(issue("title", "invalid_type", "标题必须是字符串。"));
  else {
    if (!title || title !== title.trim() || !singleLine(title)) issues.push(issue("title", "invalid_text", "标题须为无首尾空白的单行非空原文。"));
    if (codePoints(title) > 40) issues.push(issue("title", "title_too_long", "标题不能超过 40 字。"));
  }

  const body = parsed.body;
  if (typeof body !== "string") issues.push(issue("body", "invalid_type", "正文必须是字符串。"));
  else {
    const badControl = Array.from(body).some(character => {
      const code = character.codePointAt(0)!;
      return (code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127;
    });
    if (!body || body !== body.trim() || badControl) issues.push(issue("body", "invalid_text", "正文须为无首尾空白的非空原文，不含非法控制字符。"));
    if (codePoints(body.replace(/\s/g, "")) > 180) issues.push(issue("body", "body_too_long", "正文不能超过 180 个非空白字符；不截断。"));
  }

  const tags = parsed.tags;
  const cleanTags: string[] = [];
  if (!Array.isArray(tags)) issues.push(issue("tags", "invalid_type", "话题标签必须是字符串数组。"));
  else {
    if (tags.length < 1 || tags.length > 8) issues.push(issue("tags", "invalid_tag_count", "话题标签须为 1 至 8 个。"));
    tags.forEach((tag, index) => {
      const path = `tags[${index}]`;
      if (typeof tag !== "string") {
        issues.push(issue(path, "invalid_type", "话题标签必须是字符串。"));
        return;
      }
      const clean = tag.length > 0 && tag.length <= 24 && tag === tag.trim() && !tag.startsWith("#") && singleLine(tag);
      if (!clean) issues.push(issue(path, "invalid_tag", "标签须为已去掉首尾空白与#的1至24字单行原文。"));
      else cleanTags.push(tag);
    });
  }

  const cards = parsed.cards;
  const cleanCards: CandidateCardCopy[] = [];
  if (!Array.isArray(cards)) issues.push(issue("cards", "invalid_type", "卡片必须是数组。"));
  else {
    if (cards.length !== 4) issues.push(issue("cards", "invalid_card_count", "小红书图卡候选必须恰好包含四张卡。"));
    cards.forEach((card, index) => {
      const base = `cards[${index}]`;
      if (!record(card)) {
        issues.push(issue(base, "invalid_type", "每张卡片必须是对象。"));
        return;
      }
      for (const key of Object.keys(card)) {
        if (key !== "title" && key !== "caption") issues.push(issue(`${base}.${key}`, "unexpected_field", "卡片仅允许 title 与 caption。"));
      }
      const cardTitle = card.title;
      const caption = card.caption;
      let titleText = "";
      let captionText = "";
      if (typeof cardTitle !== "string") issues.push(issue(`${base}.title`, "invalid_type", "卡片标题必须是字符串。"));
      else {
        titleText = cardTitle;
        if (cardTitle !== cardTitle.trim() || !singleLine(cardTitle) || codePoints(cardTitle) < 2 || codePoints(cardTitle) > 11 || !CJK.test(cardTitle)) {
          issues.push(issue(`${base}.title`, "invalid_card_text", "卡片标题须为2至11字、含中文、单行且无首尾空白。"));
        }
      }
      if (typeof caption !== "string") issues.push(issue(`${base}.caption`, "invalid_type", "卡片文案必须是字符串。"));
      else {
        captionText = caption;
        if (caption !== caption.trim() || !singleLine(caption) || codePoints(caption) < 8 || codePoints(caption) > 23 || !CJK.test(caption)) {
          issues.push(issue(`${base}.caption`, "invalid_card_text", "卡片文案须为8至23字、含中文、单行且无首尾空白。"));
        }
      }
      cleanCards.push({ title: titleText, caption: captionText });
    });
    const total = cards.reduce<number>((sum, card) => sum + (record(card) && typeof card.caption === "string" ? codePoints(card.caption) : 0), 0);
    if (total > 180) issues.push(issue("cards", "cards_text_too_long", "四卡文案合计不能超过 180 字；不截断。"));
  }

  if (issues.length > 0) return { ok: false, issues };
  const payload: CandidateDraftPayload = { title: title as string, body: body as string, tags: cleanTags, cards: cleanCards };
  // Rebuild in fixed key order: digest is canonical across equivalent JSON key ordering/whitespace.
  const canonical = JSON.stringify({ title: payload.title, body: payload.body, tags: payload.tags, cards: payload.cards.map(card => ({ title: card.title, caption: card.caption })) });
  return { ok: true, payload, sourceDigest: createHash("sha256").update(canonical, "utf8").digest("hex") };
}

function cleanIdentifier(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max && value === value.trim()
    && Array.from(value).every(character => !forbiddenLineBreak(character.codePointAt(0)!));
}

function cleanUsage(value: unknown): CandidateUsage | null {
  if (!record(value)) return null;
  if (Object.keys(value).some(key => !["inputTokens", "outputTokens", "totalTokens", "cacheReadTokens", "cacheWriteTokens"].includes(key))) return null;
  const clean: { inputTokens?: number; outputTokens?: number; totalTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number } = {};
  for (const key of ["inputTokens", "outputTokens", "totalTokens", "cacheReadTokens", "cacheWriteTokens"] as const) {
    if (!(key in value)) continue;
    const count = value[key];
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) return null;
    clean[key] = count;
  }
  if (clean.inputTokens !== undefined && (clean.cacheReadTokens ?? 0) + (clean.cacheWriteTokens ?? 0) > clean.inputTokens) return null;
  return clean;
}

/**
 * Seals a validated payload as an immutable ready candidate. It does not persist or grant adoption;
 * the caller must durably commit the envelope before exposing any confirmation to the user.
 */
export function createCandidateEnvelope(input: CandidateEnvelopeInput): CandidateEnvelopeResult {
  if (!record(input)) return { ok: false, issues: [issue("$", "invalid_type", "信封输入必须是对象。")] };
  const parsed = parseStructuredCandidate(input.raw);
  if (!parsed.ok) return parsed;
  const issues: CandidateIssue[] = [];
  if (typeof input.accountId !== "string" || !CREATOR_ACCOUNT_ID_PATTERN.test(input.accountId)) {
    issues.push(issue("accountId", "invalid_provenance", "候选信封须绑定合法账号 ID。"));
  }
  if (!cleanIdentifier(input.delegateId, 128)) issues.push(issue("delegateId", "invalid_provenance", "委托 ID 须为无首尾空白的非空标识。"));
  if (typeof input.createdAt !== "string" || !Number.isFinite(Date.parse(input.createdAt))
    || new Date(input.createdAt).toISOString() !== input.createdAt) {
    issues.push(issue("createdAt", "invalid_provenance", "创建时间须为规范 UTC ISO 时间。"));
  }
  const provenance = record(input.provenance) ? input.provenance : null;
  let cleanProvenance: CandidateProvenance | null = null;
  if (!provenance) issues.push(issue("provenance", "invalid_provenance", "候选必须声明来源。"));
  else {
    if (Object.keys(provenance).some(key => !["runtime", "modelAlias", "usage"].includes(key))) {
      issues.push(issue("provenance", "invalid_provenance", "来源仅允许 runtime、modelAlias 与可选 usage，不存凭据或提示。"));
    }
    if (provenance.runtime !== "official-dsh") issues.push(issue("provenance.runtime", "invalid_provenance", "v1 候选来源必须是 official-dsh。"));
    if (!cleanIdentifier(provenance.modelAlias, 120)) issues.push(issue("provenance.modelAlias", "invalid_provenance", "模型别名须为无控制字符的非空逻辑名。"));
    let cleanCounts: CandidateUsage | undefined;
    if ("usage" in provenance && provenance.usage !== undefined) {
      const result = cleanUsage(provenance.usage);
        if (!result) issues.push(issue("provenance.usage", "invalid_usage", "用量只能是官方报告的非负安全整数；缓存命中/写入不能超过输入总量。"));
      else cleanCounts = result;
    }
    if (issues.length === 0) {
      cleanProvenance = { runtime: "official-dsh", modelAlias: provenance.modelAlias as string, ...(cleanCounts ? { usage: Object.freeze({ ...cleanCounts }) } : {}) };
      Object.freeze(cleanProvenance);
    }
  }
  if (issues.length > 0 || !cleanProvenance) return { ok: false, issues };
  Object.freeze(parsed.payload.tags);
  for (const card of parsed.payload.cards) Object.freeze(card);
  Object.freeze(parsed.payload.cards);
  Object.freeze(parsed.payload);
  const candidateId = createHash("sha256")
    .update(`mediadesk-candidate/v1\n${input.accountId}\n${input.delegateId}\n${parsed.sourceDigest}`, "utf8").digest("hex");
  const envelope: StructuredCandidateEnvelope = Object.freeze({
    schemaVersion: 1, candidateId, delegateId: input.delegateId, accountId: input.accountId,
    createdAt: input.createdAt, status: "ready", payload: parsed.payload, sourceDigest: parsed.sourceDigest,
    provenance: cleanProvenance,
  });
  return { ok: true, envelope };
}
