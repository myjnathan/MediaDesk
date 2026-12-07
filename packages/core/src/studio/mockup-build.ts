// Renders a built 截图样机 to a deterministic HTML page. Every color is a
// var(--studio-*) reference resolved by tokens.ts; no literal hex/rgb/hsl is
// emitted outside the :root token block, so Draft-First theme tokens stay the
// single source of color truth.
import { escapeHtml } from "./markdown.ts";
import { MOCKUP_FRAMES, type Mockup } from "./mockup-core.ts";
import {
  STUDIO_TOKEN_NAMES,
  type StudioTheme,
  type TokenMap,
} from "./tokens.ts";

export interface RenderMockupOptions {
  theme: StudioTheme;
  tokens: TokenMap;
}

function tokenDeclarations(tokens: TokenMap): string {
  const declarations: string[] = [];
  for (const name of STUDIO_TOKEN_NAMES) {
    const value = tokens[name];
    if (typeof value === "string" && value.length > 0) declarations.push(`${name}: ${value};`);
  }
  return `:root { ${declarations.join(" ")} }`;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function px(value: number): string {
  return `${round2(value)}px`;
}

function num(value: number): string {
  return `${round2(value)}`;
}

function frameOf(mockup: Mockup): { x: number; y: number } {
  return { x: mockup.geometry.outer.x, y: mockup.geometry.outer.y };
}

function chromeHtml(mockup: Mockup): string[] {
  const chrome = mockup.geometry.chrome;
  if (!chrome) return [];
  const origin = frameOf(mockup);
  const style =
    `left: ${px(chrome.x - origin.x)}; top: ${px(chrome.y - origin.y)}; ` +
    `width: ${px(chrome.width)}; height: ${px(chrome.height)};`;
  const decoration = MOCKUP_FRAMES[mockup.frame].decoration;
  const label = escapeHtml(mockup.url);
  if (decoration === "traffic-lights") {
    return [
      `<div class="mockup-chrome mockup-chrome--browser" style="${style}">`,
      '<span class="mockup-traffic-lights" aria-hidden="true">',
      '<span class="mockup-dot"></span>',
      '<span class="mockup-dot"></span>',
      '<span class="mockup-dot"></span>',
      "</span>",
      `<span class="mockup-url-pill">${label}</span>`,
      "</div>",
    ];
  }
  if (decoration === "xpost") {
    return [
      `<div class="mockup-chrome mockup-chrome--xpost" style="${style}">`,
      '<span class="mockup-avatar" aria-hidden="true"></span>',
      `<span class="mockup-handle">${label}</span>`,
      '<span class="mockup-post-dots" aria-hidden="true">···</span>',
      "</div>",
    ];
  }
  return [
    `<div class="mockup-chrome mockup-chrome--wechat" style="${style}">`,
    `<span class="mockup-source">${label}</span>`,
    "</div>",
  ];
}

function overlayHtml(mockup: Mockup): string[] {
  const decoration = MOCKUP_FRAMES[mockup.frame].decoration;
  const screen = mockup.geometry.screen;
  const origin = frameOf(mockup);
  if (decoration === "island") {
    const width = screen.width * 0.28;
    const height = Math.max(10, screen.width * 0.075);
    return [
      '<span class="mockup-island" style="' +
        `left: ${px(screen.x - origin.x + (screen.width - width) / 2)}; ` +
        `top: ${px(screen.y - origin.y + height / 2)}; ` +
        `width: ${px(width)}; height: ${px(height)};"></span>`,
      '<span class="mockup-home-bar" style="' +
        `left: ${px(screen.x - origin.x + screen.width * 0.35)}; ` +
        `top: ${px(screen.y - origin.y + screen.height - 8)}; ` +
        `width: ${px(screen.width * 0.3)}; height: 4px;"></span>`,
    ];
  }
  if (decoration === "macbook") {
    return [
      '<span class="mockup-camera" style="' +
        `left: ${px(screen.x - origin.x + screen.width / 2 - 4)}; ` +
        `top: ${px(Math.max(0, mockup.geometry.bezel / 2 - 2))}; ` +
        'width: 8px; height: 8px;"></span>',
    ];
  }
  return [];
}

function footHtml(mockup: Mockup): string[] {
  const foot = mockup.geometry.foot;
  if (!foot) return [];
  const origin = frameOf(mockup);
  const style =
    `left: ${px(foot.x - origin.x)}; top: ${px(foot.y - origin.y)}; ` +
    `width: ${px(foot.width)}; height: ${px(foot.height)};`;
  return [`<div class="mockup-foot" style="${style}"></div>`];
}

function captionHtml(mockup: Mockup): string[] {
  const caption = mockup.caption.trim();
  if (caption.length === 0) return [];
  const rect = mockup.geometry.caption;
  const style =
    `left: ${px(rect.x)}; top: ${px(rect.y)}; width: ${px(rect.width)}; ` +
    `height: ${px(rect.height)}; font-size: 20px; line-height: 28px;`;
  return [
    `<figcaption class="mockup-caption" style="${style}">${escapeHtml(mockup.caption)}</figcaption>`,
  ];
}

function imageHtml(mockup: Mockup): string[] {
  const screen = mockup.geometry.screen;
  const origin = frameOf(mockup);
  const crop = mockup.crop;
  const screenStyle =
    `left: ${px(screen.x - origin.x)}; top: ${px(screen.y - origin.y)}; ` +
    `width: ${px(screen.width)}; height: ${px(screen.height)};`;
  const imageStyle =
    `width: ${px(crop.scaledWidth)}; height: ${px(crop.scaledHeight)}; ` +
    `left: ${px(-crop.x * crop.scale)}; top: ${px(-crop.y * crop.scale)};`;
  return [
    `<div class="mockup-screen" style="${screenStyle}">`,
    `<img alt="" src="${escapeHtml(mockup.source.dataUrl)}" style="${imageStyle}" />`,
    "</div>",
  ];
}

export function renderMockupHtml(mockup: Mockup, options: RenderMockupOptions): string {
  const { geometry } = mockup;
  const blur = Math.max(6, Math.round(geometry.outer.width * 0.03));
  const shadowStyle =
    `left: ${px(geometry.outer.x)}; top: ${px(geometry.outer.y + blur / 2)}; ` +
    `width: ${px(geometry.outer.width)}; height: ${px(geometry.outer.height)}; ` +
    `border-radius: ${px(mockup.radius)}px; opacity: ${num(mockup.shadow)}; ` +
    `filter: blur(${px(blur)});`;
  const frameStyle =
    `left: ${px(geometry.outer.x)}; top: ${px(geometry.outer.y)}; ` +
    `width: ${px(geometry.outer.width)}; height: ${px(geometry.outer.height)}; ` +
    `border-radius: ${px(mockup.radius)}px;` +
    (mockup.tilt !== 0 ? ` transform: rotate(${num(mockup.tilt)}deg);` : "");
  const caption = mockup.caption.trim();
  return [
    "<!doctype html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8" />',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:" />',
    "<style>",
    tokenDeclarations(options.tokens),
    "* { box-sizing: border-box; }",
    "html, body { margin: 0; padding: 0; }",
    `body { width: ${px(mockup.width)}; height: ${px(mockup.height)}; overflow: hidden;`,
    "  background: var(--studio-bg);",
    '  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", "Microsoft YaHei", sans-serif; }',
    ".mockup { position: relative; overflow: hidden;",
    `  width: ${px(mockup.width)}; height: ${px(mockup.height)}; }`,
    ".mockup-bg { position: absolute; inset: 0; }",
    ".mockup-bg--gradient { background: linear-gradient(135deg, var(--studio-accent) 0%, var(--studio-bg) 100%); }",
    ".mockup-bg--solid { background: var(--studio-quote-bg); }",
    ".mockup-shadow { position: absolute; background: var(--studio-fg); }",
    ".mockup-frame { position: absolute; overflow: hidden; background: var(--studio-fg); }",
    ".mockup-screen { position: absolute; overflow: hidden; background: var(--studio-quote-bg); }",
    ".mockup-screen img { position: absolute; display: block; }",
    ".mockup-chrome { position: absolute; display: flex; align-items: center; gap: 8px;",
    "  padding: 0 12px; background: var(--studio-fg); }",
    ".mockup-traffic-lights { display: flex; gap: 6px; }",
    ".mockup-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--studio-muted); }",
    ".mockup-dot:first-child { background: var(--studio-accent); }",
    ".mockup-dot:nth-child(2) { background: var(--studio-rule); }",
    ".mockup-url-pill { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;",
    "  padding: 4px 12px; border-radius: 999px; background: var(--studio-quote-bg);",
    "  color: var(--studio-muted); font-size: 14px; }",
    ".mockup-island { position: absolute; border-radius: 999px; border: 2px solid var(--studio-muted);",
    "  background: var(--studio-fg); }",
    ".mockup-home-bar { position: absolute; border-radius: 999px; background: var(--studio-muted); }",
    ".mockup-camera { position: absolute; border-radius: 50%; background: var(--studio-quote-bg); }",
    ".mockup-foot { position: absolute; background: var(--studio-fg); }",
    ".mockup-avatar { width: 28px; height: 28px; border-radius: 50%; background: var(--studio-accent); }",
    ".mockup-handle { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;",
    "  color: var(--studio-bg); font-size: 14px; }",
    ".mockup-post-dots { color: var(--studio-muted); font-size: 14px; }",
    ".mockup-source { overflow: hidden; white-space: nowrap; text-overflow: ellipsis;",
    "  color: var(--studio-bg); font-size: 14px; }",
    ".mockup-caption { position: absolute; margin: 0; overflow: hidden; text-align: center;",
    "  white-space: nowrap; text-overflow: ellipsis; color: var(--studio-fg); }",
    "</style>",
    "</head>",
    `<body class="studio-theme-${mockup.theme}">`,
    `<main class="mockup" data-frame="${mockup.frame}" data-canvas="${mockup.canvas}"`,
    `  data-background="${mockup.background}" data-theme="${mockup.theme}"`,
    `  data-width="${mockup.width}" data-height="${mockup.height}"`,
    `  data-padding="${num(mockup.padding)}" data-radius="${num(mockup.radius)}"`,
    `  data-shadow="${num(mockup.shadow)}" data-tilt="${num(mockup.tilt)}"`,
    `  data-focus-x="${num(mockup.focus.x)}" data-focus-y="${num(mockup.focus.y)}"`,
    `  data-outer-x="${num(geometry.outer.x)}" data-outer-y="${num(geometry.outer.y)}"`,
    `  data-outer-width="${num(geometry.outer.width)}" data-outer-height="${num(geometry.outer.height)}"`,
    `  data-screen-x="${num(geometry.screen.x)}" data-screen-y="${num(geometry.screen.y)}"`,
    `  data-screen-width="${num(geometry.screen.width)}" data-screen-height="${num(geometry.screen.height)}"`,
    `  data-caption-y="${num(geometry.caption.y)}" data-url="${escapeHtml(mockup.url)}"`,
    `  data-has-caption="${caption.length > 0 ? "true" : "false"}">`,
    `<div class="mockup-bg mockup-bg--${mockup.background}" aria-hidden="true"></div>`,
    `<div class="mockup-shadow" aria-hidden="true" style="${shadowStyle}"></div>`,
    `<div class="mockup-frame" style="${frameStyle}">`,
    ...chromeHtml(mockup),
    ...imageHtml(mockup),
    ...overlayHtml(mockup),
    ...footHtml(mockup),
    "</div>",
    ...captionHtml(mockup),
    "</main>",
    "</body>",
    "</html>",
  ].join("\n");
}
