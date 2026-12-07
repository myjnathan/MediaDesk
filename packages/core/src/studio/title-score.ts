// On-device headline (标题) scoring for WeChat-style drafts. Fully
// deterministic: no LLM, no network, no clock, no randomness. It scores a
// title 0..100 across CJK-aware length, concrete numbers, curiosity hooks,
// keyword front-loading, punctuation abuse and 标题党/诱导性 words, returning
// a dimension breakdown plus ordered, actionable rewrite hints. Findings carry
// exact [start,end) source spans so the editor can highlight the flagged term.

export type TitleFindingCode = "TITLE_CLICKBAIT" | "TITLE_PUNCT_ABUSE" | "TITLE_TOO_LONG";

export type TitleFindingSeverity = "error" | "warn";

export interface TitleFinding {
  code: TitleFindingCode;
  severity: TitleFindingSeverity;
  message: string;
  term: string;
  start: number;
  end: number;
}

export type TitleSuggestionId =
  | "REMOVE_CLICKBAIT"
  | "FIX_PUNCTUATION"
  | "SHORTEN"
  | "EXPAND"
  | "ADD_NUMBERS"
  | "ADD_HOOK"
  | "FRONT_LOAD";

export interface TitleSuggestion {
  id: TitleSuggestionId;
  text: string;
  start?: number;
  end?: number;
}

export type TitleDimensionKey =
  | "length"
  | "numbers"
  | "hook"
  | "frontLoad"
  | "clarity"
  | "safety";

export interface TitleScoreDimension {
  key: TitleDimensionKey;
  label: string;
  score: number;
  max: number;
}

export interface TitleScoreReport {
  title: string;
  score: number;
  charCount: number;
  weightedLength: number;
  dimensions: TitleScoreDimension[];
  findings: TitleFinding[];
  suggestions: TitleSuggestion[];
}

export interface TitleScoreFailure {
  ok: false;
  code: "TITLE_INVALID_PAYLOAD";
  message: string;
}

export type TitleScoreResult = { ok: true; report: TitleScoreReport } | TitleScoreFailure;

/** Titles longer than this many UTF-16 code units are rejected outright. */
export const TITLE_MAX_CHARS = 200;
/** Below this CJK-weighted width a title reads as thin. */
export const TITLE_IDEAL_MIN_UNITS = 14;
/** Above this CJK-weighted width a title is flagged as too long. */
export const TITLE_IDEAL_MAX_UNITS = 40;
export const TITLE_SCORE_MAX = 100;

const MAX_LENGTH_SCORE = 20;
const NUMBERS_SCORE = 25;
const QUESTION_SCORE = 10;
const CURIOSITY_SCORE = 10;
const FRONT_LOAD_SCORE = 20;
const CLARITY_SCORE = 10;
const SAFETY_SCORE = 5;

const CLICKBAIT_TERMS: readonly string[] = [
  "震惊",
  "速看",
  "惊呆",
  "必看",
  "千万",
  "赶紧",
  "立即",
  "内幕",
  "揭秘",
  "吓人",
  "恐怖",
  "不看后悔",
  "一定要看",
  "史上最",
  "转疯了",
  "99%的人",
  "收藏起来",
];

const CURIOSITY_TERMS: readonly string[] = [
  "为什么",
  "如何",
  "怎样",
  "怎么",
  "秘诀",
  "方法",
  "真相",
  "原来",
  "竟然",
  "居然",
  "秘密",
  "你知道吗",
];

const STOP_PREFIXES: readonly string[] = [
  "关于",
  "对于",
  "浅谈",
  "浅析",
  "聊聊",
  "说说",
  "谈谈",
  "一则",
  "我的",
];

// Full-width CJK, kana, Hangul and full-width punctuation count as two units so
// a Chinese title is measured the way it renders rather than by code points.
const WIDE_RANGES: readonly (readonly [number, number])[] = [
  [0x3040, 0x30ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xac00, 0xd7af],
  [0xf900, 0xfaff],
  [0xff01, 0xff60],
  [0xffe0, 0xffe6],
];

const PUNCT_ABUSE_PATTERN = /[!！?？]{2,}|[。．.，,、；;]{3,}|[~～]{2,}/g;
const DIGIT_PATTERN = /\d/;
const QUESTION_PATTERN = /[？?]/;

function alternation(terms: readonly string[]): RegExp {
  return new RegExp(terms.join("|"), "g");
}

const CLICKBAIT_PATTERN = alternation(CLICKBAIT_TERMS);
const CURIOSITY_PATTERN = alternation(CURIOSITY_TERMS);

interface TextMatch {
  term: string;
  start: number;
  end: number;
}

function isWide(codePoint: number): boolean {
  for (const [low, high] of WIDE_RANGES) {
    if (codePoint >= low && codePoint <= high) return true;
  }
  return false;
}

export function weightedTitleLength(title: string): number {
  let units = 0;
  for (const char of title) {
    if (/\s/u.test(char)) continue;
    units += isWide(char.codePointAt(0) ?? 0) ? 2 : 1;
  }
  return units;
}

function collectMatches(pattern: RegExp, text: string): TextMatch[] {
  const matches: TextMatch[] = [];
  const scan = new RegExp(pattern.source, pattern.flags);
  for (const match of text.matchAll(scan)) {
    const start = match.index ?? 0;
    matches.push({ term: match[0], start, end: start + match[0].length });
  }
  return matches;
}

function firstCuriosityIndex(title: string): number {
  const matches = collectMatches(CURIOSITY_PATTERN, title);
  return matches.length > 0 ? matches[0]!.start : -1;
}

function lengthScore(units: number): number {
  if (units <= 0) return 0;
  if (units < TITLE_IDEAL_MIN_UNITS) {
    return Math.round((MAX_LENGTH_SCORE * units) / TITLE_IDEAL_MIN_UNITS);
  }
  if (units <= TITLE_IDEAL_MAX_UNITS) return MAX_LENGTH_SCORE;
  const overflow = units - TITLE_IDEAL_MAX_UNITS;
  return Math.max(
    0,
    Math.round((MAX_LENGTH_SCORE * (TITLE_IDEAL_MAX_UNITS - overflow)) / TITLE_IDEAL_MAX_UNITS),
  );
}

function frontLoadScore(title: string, hasCuriosityAtStart: boolean): number {
  const firstNonSpace = title.search(/\S/);
  if (firstNonSpace < 0) return 0;
  const firstChar = title[firstNonSpace]!;
  if (DIGIT_PATTERN.test(firstChar) || hasCuriosityAtStart) return FRONT_LOAD_SCORE;
  for (const prefix of STOP_PREFIXES) {
    if (title.startsWith(prefix, firstNonSpace)) return 0;
  }
  return Math.round(FRONT_LOAD_SCORE / 2);
}

function compareFindings(a: TitleFinding, b: TitleFinding): number {
  if (a.start !== b.start) return a.start - b.start;
  if (a.end !== b.end) return a.end - b.end;
  if (a.code === b.code) return 0;
  return a.code < b.code ? -1 : 1;
}

function invalid(message: string): TitleScoreFailure {
  return { ok: false, code: "TITLE_INVALID_PAYLOAD", message };
}

export function analyzeTitle(input: unknown): TitleScoreResult {
  if (typeof input !== "string") return invalid("标题必须是字符串。");
  if (input.length > TITLE_MAX_CHARS) {
    return invalid(`标题超过 ${TITLE_MAX_CHARS} 字上限。`);
  }
  if (input.trim().length === 0) return invalid("标题不能为空。");

  const title = input;
  const units = weightedTitleLength(title);
  const charCount = Array.from(title).length;
  const hasDigits = DIGIT_PATTERN.test(title);
  const hasQuestion = QUESTION_PATTERN.test(title);
  const curiosityIndex = firstCuriosityIndex(title);
  const hasCuriosity = curiosityIndex >= 0;
  const curiosityAtStart = curiosityIndex === title.search(/\S/);
  const frontScore = frontLoadScore(title, curiosityAtStart);

  const clickbait = collectMatches(CLICKBAIT_PATTERN, title);
  const punctuation = collectMatches(PUNCT_ABUSE_PATTERN, title);
  const tooLong = units > TITLE_IDEAL_MAX_UNITS;

  const findings: TitleFinding[] = [];
  for (const term of clickbait) {
    findings.push({
      code: "TITLE_CLICKBAIT",
      severity: "error",
      message: `诱导性标题党用词：${term.term}`,
      term: term.term,
      start: term.start,
      end: term.end,
    });
  }
  for (const term of punctuation) {
    findings.push({
      code: "TITLE_PUNCT_ABUSE",
      severity: "warn",
      message: `夸张标点：${term.term}`,
      term: term.term,
      start: term.start,
      end: term.end,
    });
  }
  if (tooLong) {
    findings.push({
      code: "TITLE_TOO_LONG",
      severity: "warn",
      message: `标题过长（${units} 单位，建议 ${TITLE_IDEAL_MAX_UNITS} 单位内）`,
      term: title,
      start: 0,
      end: title.length,
    });
  }
  findings.sort(compareFindings);

  const dimensions: TitleScoreDimension[] = [
    { key: "length", label: "长度", score: lengthScore(units), max: MAX_LENGTH_SCORE },
    { key: "numbers", label: "数字", score: hasDigits ? NUMBERS_SCORE : 0, max: NUMBERS_SCORE },
    {
      key: "hook",
      label: "钩子",
      score: (hasQuestion ? QUESTION_SCORE : 0) + (hasCuriosity ? CURIOSITY_SCORE : 0),
      max: QUESTION_SCORE + CURIOSITY_SCORE,
    },
    {
      key: "frontLoad",
      label: "前置",
      score: frontScore,
      max: FRONT_LOAD_SCORE,
    },
    {
      key: "clarity",
      label: "标点",
      score: punctuation.length > 0 ? 0 : CLARITY_SCORE,
      max: CLARITY_SCORE,
    },
    { key: "safety", label: "无诱导", score: clickbait.length > 0 ? 0 : SAFETY_SCORE, max: SAFETY_SCORE },
  ];
  const rawScore = dimensions.reduce((sum, dimension) => sum + dimension.score, 0);
  const score = Math.max(0, Math.min(TITLE_SCORE_MAX, Math.round(rawScore)));

  const suggestions: TitleSuggestion[] = [];
  for (const term of clickbait) {
    suggestions.push({
      id: "REMOVE_CLICKBAIT",
      text: `去掉诱导词「${term.term}」`,
      start: term.start,
      end: term.end,
    });
  }
  for (const term of punctuation) {
    suggestions.push({
      id: "FIX_PUNCTUATION",
      text: `去掉夸张标点「${term.term}」`,
      start: term.start,
      end: term.end,
    });
  }
  if (tooLong) {
    suggestions.push({ id: "SHORTEN", text: "缩短到 20 字内", start: 0, end: title.length });
  }
  if (units < TITLE_IDEAL_MIN_UNITS) {
    suggestions.push({ id: "EXPAND", text: "补充核心信息，避免标题过短" });
  }
  if (!hasDigits) suggestions.push({ id: "ADD_NUMBERS", text: "加入具体数字" });
  if (!hasQuestion && !hasCuriosity) {
    suggestions.push({ id: "ADD_HOOK", text: "加入疑问或悬念，激发好奇" });
  }
  if (frontScore < FRONT_LOAD_SCORE) {
    suggestions.push({ id: "FRONT_LOAD", text: "把核心关键词前置" });
  }

  return {
    ok: true,
    report: {
      title,
      score,
      charCount,
      weightedLength: units,
      dimensions,
      findings,
      suggestions,
    },
  };
}
