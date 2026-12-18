import type { ParsedCliArgs } from "./types.ts";

/**
 * Splits a shell-style CLI command string into argv tokens without ever
 * invoking a shell. Supports single quotes, double quotes, and backslash escapes.
 */
export function tokenizeCliCommand(input: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let escaping = false;
  let hasToken = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    if (escaping) {
      current += ch;
      escaping = false;
      hasToken = true;
      continue;
    }
    if (ch === "\\" && quote !== "'") {
      escaping = true;
      hasToken = true;
      continue;
    }
    if (quote !== null) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      hasToken = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current);
        current = "";
        hasToken = false;
      }
      continue;
    }
    current += ch;
    hasToken = true;
  }

  if (escaping) current += "\\";
  if (hasToken) tokens.push(current);

  if (tokens.length > 0 && (tokens[0] === "mediadesk" || tokens[0] === "/cli")) {
    tokens.shift();
  }
  return tokens;
}

export function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]!;
    if (token === "--") {
      for (let j = i + 1; j < argv.length; j += 1) {
        positionals.push(argv[j]!);
      }
      break;
    }
    if (token.startsWith("--") && token.length > 2) {
      const body = token.slice(2);
      const eq = body.indexOf("=");
      if (eq >= 0) {
        flags[body.slice(0, eq)] = body.slice(eq + 1);
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          flags[body] = next;
          i += 1;
        } else {
          flags[body] = true;
        }
      }
      continue;
    }
    if (token === "-h") {
      flags.help = true;
      continue;
    }
    if (token === "-j") {
      flags.json = true;
      continue;
    }
    positionals.push(token);
  }

  return { positionals, flags };
}

export function flagString(
  flags: Record<string, string | boolean>,
  ...names: string[]
): string | undefined {
  for (const name of names) {
    const value = flags[name];
    if (typeof value === "string") return value;
  }
  return undefined;
}

export function flagNumber(
  flags: Record<string, string | boolean>,
  ...names: string[]
): number | undefined {
  const raw = flagString(flags, ...names);
  if (raw === undefined) return undefined;
  const num = Number(raw);
  return Number.isFinite(num) ? num : undefined;
}

export function flagBool(
  flags: Record<string, string | boolean>,
  ...names: string[]
): boolean | undefined {
  for (const name of names) {
    const value = flags[name];
    if (typeof value === "boolean") return value;
    if (typeof value === "string") {
      const lower = value.trim().toLowerCase();
      if (lower === "true" || lower === "1" || lower === "yes" || lower === "on") return true;
      if (lower === "false" || lower === "0" || lower === "no" || lower === "off") return false;
    }
  }
  return undefined;
}

export function flagList(flags: Record<string, string | boolean>, ...names: string[]): string[] {
  const raw = flagString(flags, ...names);
  if (!raw) return [];
  return raw
    .split(/[,\s，]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}
