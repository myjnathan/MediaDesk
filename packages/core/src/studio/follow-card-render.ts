// HTML view of a planned 关注卡片. Kept apart from the layout module so the pure
// layout/contrast logic stays small; this side only turns numbers already on the
// plan into CSS/HTML and never re-derives them.
import { escapeHtml } from "./markdown.ts";
import { STUDIO_TOKEN_NAMES, type StudioTheme, type TokenMap } from "./tokens.ts";
import { countDarkModules, type FollowCardLayout, type FollowCardPlan } from "./follow-card.ts";

function tokenDeclarations(tokens: TokenMap, card: FollowCardPlan): string {
  const declarations: string[] = [];
  for (const name of STUDIO_TOKEN_NAMES) {
    const value = tokens[name];
    if (typeof value === "string" && value.length > 0) declarations.push(`${name}: ${value};`);
  }
  declarations.push(`--follow-qr-dark: var(${card.palette.darkToken});`);
  declarations.push(`--follow-qr-light: var(${card.palette.lightToken});`);
  return `:root { ${declarations.join(" ")} }`;
}

function renderQrSvg(card: FollowCardLayout): string {
  const quiet = card.quietZone;
  const view = card.qr.size + quiet * 2;
  const rects: string[] = [];
  for (let y = 0; y < card.qr.size; y++) {
    for (let x = 0; x < card.qr.size; x++) {
      if (card.qr.cells[y * card.qr.size + x] !== 1) continue;
      rects.push(`<rect class="follow-qr-module" x="${x}" y="${y}" width="1" height="1" />`);
    }
  }
  return [
    `<svg class="follow-qr-svg" viewBox="${-quiet} ${-quiet} ${view} ${view}"`,
    '  preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges"',
    '  role="img" aria-label="关注二维码">',
    `<rect class="follow-qr-light" x="${-quiet}" y="${-quiet}" width="${view}" height="${view}" />`,
    ...rects,
    "</svg>",
  ].join("\n");
}

export interface RenderFollowCardOptions {
  theme: StudioTheme;
  tokens: TokenMap;
  fonts?: { title?: string; body?: string };
}

export function renderFollowCardHtml(
  card: FollowCardPlan,
  options: RenderFollowCardOptions,
): string {
  const px = (value: number): string => `${value}px`;
  const bodyFont =
    options.fonts?.body ??
    '-apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", "Microsoft YaHei", sans-serif';
  const unit = Math.min(card.width, card.height);
  const captionY = card.qrRect.y + card.qrRect.size + Math.round(unit * 0.025);
  // The avatar/logo URLs are data URLs validated in buildFollowCardLayout, so
  // they are safe to place in src without a token lookup.
  const avatar =
    card.avatar && card.avatarDataUrl
      ? `<img class="follow-card-avatar" src="${escapeHtml(card.avatarDataUrl)}" ` +
        `style="width:${px(card.avatar.size)};height:${px(card.avatar.size)}" alt="" />`
      : "";
  const logo =
    card.logo && card.logoDataUrl
      ? `<img class="follow-card-logo" src="${escapeHtml(card.logoDataUrl)}" ` +
        `style="width:${px(card.logo.size)};height:${px(card.logo.size)}" alt="" />`
      : "";
  const handle =
    card.handle.text.length > 0
      ? `<span class="follow-card-handle">${escapeHtml(card.handle.text)}</span>`
      : "";
  const brandRow =
    avatar.length > 0 || logo.length > 0 || handle.length > 0
      ? `<div class="follow-card-brand" style="left:${px(card.padding)};top:${px(card.brandY)};` +
        `right:${px(card.padding)};height:${px(card.brandHeight)}">${avatar}${handle}${logo}</div>`
      : "";

  return [
    "<!doctype html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8" />',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:" />',
    "<style>",
    tokenDeclarations(options.tokens, card),
    "* { box-sizing: border-box; }",
    "html, body { margin: 0; padding: 0; }",
    `body { width: ${px(card.width)}; height: ${px(card.height)}; overflow: hidden;`,
    "  background: var(--studio-bg); color: var(--studio-fg);",
    '  font-family: ' + bodyFont + '; }',
    `.follow-card { position: relative; width: ${px(card.width)}; height: ${px(card.height)}; overflow: hidden;`,
    "  background: var(--studio-bg); }",
    ".follow-card-brand { position: absolute; display: flex; align-items: center; gap: 16px; }",
    ".follow-card-avatar { border-radius: 50%; object-fit: cover; background: var(--studio-quote-bg); }",
    ".follow-card-logo { margin-left: auto; object-fit: contain; }",
    `.follow-card-handle { color: var(--studio-fg); font-size: ${px(Math.round(unit * 0.045))};`,
    "  font-weight: 600; letter-spacing: 0.01em; }",
    `.follow-card-qr { position: absolute; left: ${px(card.qrRect.x)}; top: ${px(card.qrRect.y)};`,
    `  width: ${px(card.qrRect.size)}; height: ${px(card.qrRect.size)}; }`,
    ".follow-qr-light { fill: var(--follow-qr-light); }",
    ".follow-qr-module { fill: var(--follow-qr-dark); }",
    `.follow-card-caption { position: absolute; left: ${px(card.padding)}; top: ${px(captionY)};`,
    `  width: ${px(card.width - card.padding * 2)}; text-align: center; }`,
    `.follow-card-caption-text { margin: 0; color: var(--studio-fg);`,
    `  font-size: ${px(Math.round(unit * 0.05))}; line-height: 1.25; font-weight: 600; }`,
    `.follow-card-tagline { margin: ${px(Math.round(unit * 0.012))} 0 0;`,
    `  color: var(--studio-muted); font-size: ${px(Math.round(unit * 0.032))}; line-height: 1.3; }`,
    "</style>",
    "</head>",
    `<body class="studio-theme-${card.theme}">`,
    `<main class="follow-card" id="follow-card" data-preset="${card.preset}"`,
    `  data-width="${card.width}" data-height="${card.height}"`,
    `  data-matrix-size="${card.qr.size}" data-module-count="${countDarkModules(card)}"`,
    `  data-quiet-zone="${card.quietZone}" data-contrast="${card.palette.contrastRatio}"`,
    `  data-contrast-repaired="${String(card.palette.repaired)}">`,
    brandRow,
    `<div class="follow-card-qr">${renderQrSvg(card)}</div>`,
    '<div class="follow-card-caption">',
    `<p class="follow-card-caption-text">${escapeHtml(card.caption.text)}</p>`,
    card.tagline.text.length > 0
      ? `<p class="follow-card-tagline">${escapeHtml(card.tagline.text)}</p>`
      : "",
    "</div>",
    "</main>",
    "</body>",
    "</html>",
  ].join("\n");
}
