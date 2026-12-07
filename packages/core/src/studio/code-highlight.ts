// Dependency-free source tokenizer for local code cards. It never fetches a
// grammar or touches the network: each language is a small keyword set plus
// comment/string rules, and every token carries an exact [start, end) span so
// the caller can prove `code.slice` and the token text agree.

export const CODE_LANGUAGES = [
  "ts",
  "js",
  "json",
  "css",
  "html",
  "shell",
  "python",
  "go",
  "plain",
] as const;

export type CodeLanguage = (typeof CODE_LANGUAGES)[number];

export const CODE_LANGUAGE_LABELS: Record<CodeLanguage, string> = {
  ts: "TypeScript",
  js: "JavaScript",
  json: "JSON",
  css: "CSS",
  html: "HTML",
  shell: "Shell",
  python: "Python",
  go: "Go",
  plain: "纯文本",
};

export type CodeTokenKind =
  | "keyword"
  | "string"
  | "comment"
  | "number"
  | "operator"
  | "punctuation"
  | "function"
  | "plain";

export interface CodeToken {
  kind: CodeTokenKind;
  start: number;
  end: number;
  text: string;
}

interface LanguageSpec {
  keywords: ReadonlySet<string>;
  caseInsensitive?: boolean;
  lineComment?: readonly string[];
  blockComment?: boolean;
  tripleQuote?: boolean;
  functionCalls?: boolean;
  html?: boolean;
}

const JS_KEYWORDS = new Set([
  "const", "let", "var", "function", "return", "if", "else", "for", "while",
  "do", "break", "continue", "class", "extends", "new", "import", "export",
  "from", "default", "async", "await", "try", "catch", "finally", "throw",
  "typeof", "instanceof", "in", "of", "this", "super", "null", "undefined",
  "true", "false", "interface", "type", "enum", "implements", "public",
  "private", "protected", "readonly", "static", "as", "abstract", "declare",
  "namespace", "keyof", "infer", "never", "unknown", "any", "void", "yield",
  "switch", "case", "delete",
]);

const SHELL_KEYWORDS = new Set([
  "if", "then", "else", "elif", "fi", "for", "in", "do", "done", "case",
  "esac", "while", "until", "function", "return", "local", "export", "unset",
  "readonly", "declare", "select", "time",
]);

const PYTHON_KEYWORDS = new Set([
  "def", "class", "return", "if", "elif", "else", "for", "while", "in",
  "import", "from", "as", "pass", "break", "continue", "try", "except",
  "finally", "raise", "with", "lambda", "yield", "global", "nonlocal",
  "assert", "del", "is", "not", "and", "or", "None", "True", "False",
  "async", "await",
]);

const GO_KEYWORDS = new Set([
  "package", "import", "func", "return", "if", "else", "for", "range",
  "switch", "case", "default", "var", "const", "type", "struct", "interface",
  "map", "chan", "go", "defer", "select", "break", "continue", "fallthrough",
  "nil", "true", "false",
]);

const CSS_KEYWORDS = new Set(["media", "import", "supports", "keyframes", "font-face", "root"]);

const SPECS: Partial<Record<CodeLanguage, LanguageSpec>> = {
  ts: { keywords: JS_KEYWORDS, lineComment: ["//"], blockComment: true, functionCalls: true },
  js: { keywords: JS_KEYWORDS, lineComment: ["//"], blockComment: true, functionCalls: true },
  json: { keywords: new Set(["true", "false", "null"]) },
  css: { keywords: CSS_KEYWORDS, blockComment: true, functionCalls: true },
  html: { keywords: new Set(), html: true },
  shell: { keywords: SHELL_KEYWORDS, lineComment: ["#"] },
  python: { keywords: PYTHON_KEYWORDS, lineComment: ["#"], tripleQuote: true, functionCalls: true },
  go: { keywords: GO_KEYWORDS, lineComment: ["//"], blockComment: true, functionCalls: true },
};

const OPERATOR_CHARS = "+-*/%=<>!&|^~?:";
const PUNCTUATION_CHARS = "(){}[];,.@#";

export function isCodeLanguage(value: unknown): value is CodeLanguage {
  return typeof value === "string" && (CODE_LANGUAGES as readonly string[]).includes(value);
}

function scanString(code: string, start: number, quote: string, allowEscape: boolean): number {
  let index = start + 1;
  while (index < code.length) {
    const char = code[index]!;
    if (allowEscape && char === "\\") {
      index += 2;
      continue;
    }
    if (char === quote) return index + 1;
    // An unterminated single-line string stops at the newline, which the line
    // splitter then treats as a hard line boundary.
    if (char === "\n" && quote !== "`") return index;
    index += 1;
  }
  return code.length;
}

function tokenizePlain(code: string): CodeToken[] {
  const tokens: CodeToken[] = [];
  let index = 0;
  while (index < code.length) {
    const start = index;
    const whitespace = /\s/u.test(code[index]!);
    while (index < code.length && /\s/u.test(code[index]!) === whitespace) index += 1;
    tokens.push({ kind: "plain", start, end: index, text: code.slice(start, index) });
  }
  return tokens;
}

function tokenizeHtml(code: string): CodeToken[] {
  const tokens: CodeToken[] = [];
  const push = (kind: CodeTokenKind, start: number, end: number): void => {
    if (end > start) tokens.push({ kind, start, end, text: code.slice(start, end) });
  };
  let index = 0;
  while (index < code.length) {
    if (code.startsWith("<!--", index)) {
      const close = code.indexOf("-->", index + 4);
      const end = close < 0 ? code.length : close + 3;
      push("comment", index, end);
      index = end;
      continue;
    }
    if (code[index] === "<") {
      const tagStart = index;
      let cursor = index + 1;
      push("punctuation", tagStart, tagStart + 1);
      if (code[cursor] === "/") {
        push("punctuation", cursor, cursor + 1);
        cursor += 1;
      }
      const nameStart = cursor;
      while (cursor < code.length && /[A-Za-z0-9-]/.test(code[cursor]!)) cursor += 1;
      if (cursor > nameStart) push("keyword", nameStart, cursor);
      while (cursor < code.length && code[cursor] !== ">") {
        const char = code[cursor]!;
        if (char === '"' || char === "'") {
          const end = scanString(code, cursor, char, false);
          push("string", cursor, end);
          cursor = end;
        } else if (/\s/u.test(char)) {
          let end = cursor + 1;
          while (end < code.length && /\s/u.test(code[end]!)) end += 1;
          push("plain", cursor, end);
          cursor = end;
        } else if (char === "=") {
          push("operator", cursor, cursor + 1);
          cursor += 1;
        } else if (char === "/") {
          push("punctuation", cursor, cursor + 1);
          cursor += 1;
        } else {
          let end = cursor + 1;
          while (end < code.length && !/[\s=/>"']/.test(code[end]!)) end += 1;
          push("plain", cursor, end);
          cursor = end;
        }
      }
      if (cursor < code.length && code[cursor] === ">") {
        push("punctuation", cursor, cursor + 1);
        cursor += 1;
      }
      index = cursor;
      continue;
    }
    let end = index + 1;
    while (end < code.length && code[end] !== "<") end += 1;
    push("plain", index, end);
    index = end;
  }
  return tokens;
}

function tokenizeGeneric(code: string, spec: LanguageSpec): CodeToken[] {
  const tokens: CodeToken[] = [];
  const push = (kind: CodeTokenKind, start: number, end: number): void => {
    if (end > start) tokens.push({ kind, start, end, text: code.slice(start, end) });
  };
  let index = 0;
  while (index < code.length) {
    if (spec.blockComment && code.startsWith("/*", index)) {
      const close = code.indexOf("*/", index + 2);
      const end = close < 0 ? code.length : close + 2;
      push("comment", index, end);
      index = end;
      continue;
    }
    const lineMarker = spec.lineComment?.find((marker) => code.startsWith(marker, index));
    if (lineMarker) {
      const newline = code.indexOf("\n", index);
      const end = newline < 0 ? code.length : newline;
      push("comment", index, end);
      index = end;
      continue;
    }
    if (spec.tripleQuote && (code.startsWith('"""', index) || code.startsWith("'''", index))) {
      const marker = code.slice(index, index + 3);
      const close = code.indexOf(marker, index + 3);
      const end = close < 0 ? code.length : close + 3;
      push("string", index, end);
      index = end;
      continue;
    }
    const char = code[index]!;
    if (char === '"' || char === "'" || char === "`") {
      const allowEscape = !(spec.lineComment?.includes("#") && char === "'");
      const end = scanString(code, index, char, allowEscape);
      push("string", index, end);
      index = end;
      continue;
    }
    if (/\s/u.test(char)) {
      let end = index + 1;
      while (end < code.length && /\s/u.test(code[end]!)) end += 1;
      push("plain", index, end);
      index = end;
      continue;
    }
    if (/[0-9]/.test(char) || (char === "." && /[0-9]/.test(code[index + 1] ?? ""))) {
      let end = index + 1;
      while (end < code.length && /[0-9a-fA-FxXoObBnN._]/.test(code[end]!)) end += 1;
      push("number", index, end);
      index = end;
      continue;
    }
    if (/[A-Za-z_$]/.test(char)) {
      let end = index + 1;
      while (end < code.length && /[A-Za-z0-9_$]/.test(code[end]!)) end += 1;
      const raw = code.slice(index, end);
      const word = spec.caseInsensitive ? raw.toLowerCase() : raw;
      let kind: CodeTokenKind = spec.keywords.has(word) ? "keyword" : "plain";
      if (kind === "plain" && spec.functionCalls) {
        let lookahead = end;
        while (lookahead < code.length && (code[lookahead] === " " || code[lookahead] === "\t")) {
          lookahead += 1;
        }
        if (code[lookahead] === "(") kind = "function";
      }
      push(kind, index, end);
      index = end;
      continue;
    }
    if (OPERATOR_CHARS.includes(char)) {
      let end = index + 1;
      while (end < code.length && OPERATOR_CHARS.includes(code[end]!)) end += 1;
      push("operator", index, end);
      index = end;
      continue;
    }
    if (PUNCTUATION_CHARS.includes(char)) {
      push("punctuation", index, index + 1);
      index += 1;
      continue;
    }
    let end = index + 1;
    while (
      end < code.length &&
      !/[\sA-Za-z0-9_$]/.test(code[end]!) &&
      !OPERATOR_CHARS.includes(code[end]!) &&
      !PUNCTUATION_CHARS.includes(code[end]!)
    ) {
      end += 1;
    }
    push("plain", index, end);
    index = end;
  }
  return tokens;
}

export function tokenizeCode(code: string, language: CodeLanguage | string): CodeToken[] {
  if (typeof code !== "string" || code.length === 0) return [];
  const spec = isCodeLanguage(language) ? SPECS[language] : undefined;
  if (language === "plain") return tokenizePlain(code);
  if (spec?.html) return tokenizeHtml(code);
  if (spec) return tokenizeGeneric(code, spec);
  return [{ kind: "plain", start: 0, end: code.length, text: code }];
}

// Splitting at newline characters is a hard line boundary, never a break inside
// a token's visible run. Multi-line comments/strings become one token per line.
export function splitTokensIntoLogicalLines(tokens: readonly CodeToken[]): CodeToken[][] {
  const lines: CodeToken[][] = [[]];
  for (const token of tokens) {
    let segmentStart = token.start;
    let index = 0;
    while (index < token.text.length) {
      const newline = token.text.indexOf("\n", index);
      if (newline < 0) {
        if (index < token.text.length) {
          lines[lines.length - 1]!.push({
            kind: token.kind,
            start: segmentStart,
            end: token.end,
            text: token.text.slice(index),
          });
        }
        break;
      }
      if (newline > index) {
        lines[lines.length - 1]!.push({
          kind: token.kind,
          start: segmentStart,
          end: token.start + newline,
          text: token.text.slice(index, newline),
        });
      }
      lines.push([]);
      index = newline + 1;
      segmentStart = token.start + index;
    }
  }
  return lines;
}
