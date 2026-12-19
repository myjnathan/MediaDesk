const TITLE_FIELDS = ["title", "name", "subject", "heading"] as const;
const BODY_FIELDS = [
  "markdown",
  "content",
  "body",
  "text",
  "message",
  "summary",
  "description",
  "prompt",
  "detail",
  "note",
  "notes",
] as const;

export interface IndexDocument {
  docId: string;
  title: string;
  body: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function pickString(record: Record<string, unknown>, fields: readonly string[]): string | null {
  for (const field of fields) {
    const value = nonEmptyString(record[field]);
    if (value !== null) return value;
  }
  return null;
}

function toDocument(entry: unknown, index: number): IndexDocument | null {
  if (typeof entry === "string") {
    const body = entry.trim();
    return body.length > 0 ? { docId: String(index), title: "", body: entry } : null;
  }
  if (!isRecord(entry)) return null;
  const docId = pickString(entry, ["id", "keyId", "docId", "turnId"]) ?? String(index);
  const title = pickString(entry, TITLE_FIELDS) ?? "";
  const body = BODY_FIELDS.map((field) => nonEmptyString(entry[field]))
    .filter((value): value is string => value !== null)
    .join("\n");
  if (title.length === 0 && body.length === 0) return null;
  return { docId, title, body };
}

/** Flattens a stored JSON collection into searchable documents (drafts, chat turns...). */
export function extractDocuments(value: unknown): IndexDocument[] {
  if (Array.isArray(value)) {
    const docs: IndexDocument[] = [];
    value.forEach((entry, index) => {
      const doc = toDocument(entry, index);
      if (doc) docs.push(doc);
    });
    return docs;
  }
  const single = toDocument(value, 0);
  return single ? [single] : [];
}

export function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export function likePattern(query: string): string {
  return `%${query.replace(/[\\%_]/g, "\\$&")}%`;
}

const MIN_FTS5_TOKEN_LENGTH = 3;
const FTS5_OPERATOR_WORDS = /\b(?:AND|OR|NOT|NEAR)\b/gi;
const CJK_RUN = /[㐀-䶿一-鿿豈-﫿぀-ヿ가-힯]+/g;
const LATIN_WORD = /[A-Za-z0-9_]+/g;

function sanitizeFts5(raw: string): string {
  return raw
    .replace(/"/g, "")
    .replace(FTS5_OPERATOR_WORDS, " ")
    .replace(/[*():^]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Builds FTS5 query variants: a sanitized exact phrase and an OR of distinct
 * CJK runs (>=3 chars) or Latin/digit words (>=3 chars). The OR variant fixes
 * CJK multi-word searches that previously returned zero trigram hits.
 */
export function buildFts5Query(raw: string): {
  exactPhrase: string | null;
  orTokens: string | null;
} {
  const cleaned = sanitizeFts5(raw);
  const exactPhrase = cleaned.length >= MIN_FTS5_TOKEN_LENGTH ? `"${cleaned}"` : null;
  const tokens: string[] = [];
  const seen = new Set<string>();
  const push = (token: string): void => {
    const key = token.toLowerCase();
    if (token.length < MIN_FTS5_TOKEN_LENGTH || seen.has(key)) return;
    seen.add(key);
    tokens.push(token);
  };
  for (const match of cleaned.matchAll(CJK_RUN)) push(match[0]);
  for (const match of cleaned.matchAll(LATIN_WORD)) push(match[0]);
  const orTokens = tokens.length > 0 ? tokens.map((token) => `"${token}"`).join(" OR ") : null;
  return { exactPhrase, orTokens };
}
