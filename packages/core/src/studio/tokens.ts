export type StudioTheme = "apple" | "paper" | "ink";

export type TokenMap = Record<string, string>;

export const STUDIO_THEMES: readonly StudioTheme[] = ["apple", "paper", "ink"];

export const STUDIO_TOKEN_NAMES = [
  "--studio-bg",
  "--studio-fg",
  "--studio-muted",
  "--studio-accent",
  "--studio-rule",
  "--studio-quote-bg",
  "--studio-code-bg",
  "--studio-title",
] as const;

export type StudioTokenName = (typeof STUDIO_TOKEN_NAMES)[number];

export interface DesignTokens {
  root: TokenMap;
  themes: Record<StudioTheme, TokenMap>;
}

function collectBlocks(css: string, pattern: RegExp): string[] {
  const bodies: string[] = [];
  for (const match of css.matchAll(pattern)) bodies.push(match[1] ?? "");
  return bodies;
}

function parseDeclarations(bodies: string[], target: TokenMap): TokenMap {
  for (const body of bodies) {
    for (const declaration of body.split(";")) {
      const separator = declaration.indexOf(":");
      if (separator < 0) continue;
      const name = declaration.slice(0, separator).trim();
      const value = declaration.slice(separator + 1).trim();
      if (!name.startsWith("--") || value.length === 0) continue;
      target[name] = value;
    }
  }
  return target;
}

export function parseDesignTokens(cssText: string): DesignTokens {
  const root = parseDeclarations(collectBlocks(cssText, /:root\s*\{([^}]*)\}/g), {});
  const themes: Record<StudioTheme, TokenMap> = { apple: {}, paper: {}, ink: {} };
  for (const theme of STUDIO_THEMES) {
    const pattern = new RegExp(`\\.studio-theme-${theme}\\s*\\{([^}]*)\\}`, "g");
    themes[theme] = parseDeclarations(collectBlocks(cssText, pattern), {});
  }
  return { root, themes };
}

export function resolveStudioTheme(tokens: DesignTokens, theme: StudioTheme): TokenMap {
  const merged: TokenMap = { ...tokens.root, ...tokens.themes[theme] };
  const visiting = new Set<string>();

  const expand = (value: string): string =>
    value.replace(
      /var\(\s*(--[\w-]+)\s*(?:,\s*([^)]*))?\)/g,
      (_match, name: string, fallback: string | undefined) => {
        if (visiting.has(name)) return "";
        if (!(name in merged)) return fallback !== undefined ? expand(fallback) : "";
        visiting.add(name);
        const resolved = expand(merged[name]!);
        visiting.delete(name);
        return resolved;
      },
    );

  const resolved: TokenMap = {};
  for (const name of Object.keys(merged)) {
    visiting.clear();
    visiting.add(name);
    resolved[name] = expand(merged[name]!);
    visiting.delete(name);
  }
  return resolved;
}
