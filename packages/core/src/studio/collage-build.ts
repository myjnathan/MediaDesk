// Builds and renders a 图文拼版: buildCollage validates the resolved sources and
// maps each cell to its focal-anchored crop; renderCollageHtml emits a
// deterministic HTML string whose every color is a var(--studio-*) token.
import { escapeHtml } from "./markdown.ts";
import {
  STUDIO_TOKEN_NAMES,
  STUDIO_THEMES,
  type StudioTheme,
  type TokenMap,
} from "./tokens.ts";
import {
  COLLAGE_MAX_IMAGES,
  COLLAGE_MIN_IMAGES,
  computeCollageCrop,
  computeCollageLayout,
  readSource,
  type Collage,
  type CollageBuildOptions,
  type CollageBuildResult,
  type CollageCell,
  type CollageImageSource,
} from "./collage-core.ts";

const DEFAULT_FOCUS = { x: 0.5, y: 0.5 } as const;

export function buildCollage(options: CollageBuildOptions): CollageBuildResult {
  const fail = (message: string): CollageBuildResult => ({
    ok: false,
    code: "COLLAGE_INVALID_OPTION",
    message,
  });
  if (!Array.isArray(options.images)) return fail("images must be an array");
  if (options.images.length < COLLAGE_MIN_IMAGES || options.images.length > COLLAGE_MAX_IMAGES) {
    return fail(`images must contain between ${COLLAGE_MIN_IMAGES} and ${COLLAGE_MAX_IMAGES} entries`);
  }
  if (!(STUDIO_THEMES as readonly string[]).includes(options.theme)) {
    return fail(`unknown theme: ${String(options.theme)}`);
  }
  const sources: CollageImageSource[] = [];
  for (const [index, value] of options.images.entries()) {
    const source = readSource(value, index);
    if (!source.ok) return fail(source.message);
    sources.push(source.source);
  }
  const layoutResult = computeCollageLayout({
    images: sources.length,
    preset: options.preset,
    canvasRatio: options.canvasRatio,
    ...(options.gutter !== undefined ? { gutter: options.gutter } : {}),
    ...(options.padding !== undefined ? { padding: options.padding } : {}),
  });
  if (!layoutResult.ok) return layoutResult;
  const layout = layoutResult.layout;

  const cells: CollageCell[] = layout.cells.map((rect, index) => {
    const source = sources[index]!;
    const fit = source.fit ?? "cover";
    const focus = source.focus ?? { ...DEFAULT_FOCUS };
    return {
      ...rect,
      index,
      fit,
      focus,
      caption: source.caption ?? "",
      crop: computeCollageCrop(source.width, source.height, rect.width, rect.height, fit, focus),
      source,
    };
  });

  return {
    ok: true,
    collage: {
      width: layout.width,
      height: layout.height,
      preset: layout.preset,
      canvasRatio: layout.canvasRatio,
      gutter: layout.gutter,
      padding: layout.padding,
      columns: layout.columns,
      rows: layout.rows,
      theme: options.theme,
      cells,
    },
  };
}

function tokenDeclarations(tokens: TokenMap): string {
  const declarations: string[] = [];
  for (const name of STUDIO_TOKEN_NAMES) {
    const value = tokens[name];
    if (typeof value === "string" && value.length > 0) declarations.push(`${name}: ${value};`);
  }
  for (const name of ["--radius-control", "--radius-card"]) {
    const value = tokens[name];
    if (typeof value === "string" && value.length > 0) declarations.push(`${name}: ${value};`);
  }
  return `:root { ${declarations.join(" ")} }`;
}

export interface RenderCollageOptions {
  theme: StudioTheme;
  tokens: TokenMap;
}

function px(value: number): string {
  return `${Math.round(value * 100) / 100}px`;
}

function captionFontSize(cell: CollageCell): number {
  return Math.max(12, Math.min(32, Math.round(cell.height * 0.12)));
}

function cellHtml(cell: CollageCell): string {
  const style =
    `left: ${px(cell.x)}; top: ${px(cell.y)}; ` +
    `width: ${px(cell.width)}; height: ${px(cell.height)};`;
  const image =
    `<img alt="" src="${escapeHtml(cell.source.dataUrl)}" style="` +
    `width: ${px(cell.crop.scaledWidth)}; height: ${px(cell.crop.scaledHeight)}; ` +
    `left: ${px(cell.crop.offsetX)}; top: ${px(cell.crop.offsetY)};" />`;
  const caption = cell.caption.trim();
  const captionBlock =
    caption.length > 0
      ? [
          `<figcaption class="collage-caption" style="font-size: ${px(captionFontSize(cell))};">` +
            `${escapeHtml(cell.caption)}</figcaption>`,
        ]
      : [];
  return [
    `<figure class="collage-cell" data-cell-index="${cell.index}" data-fit="${cell.fit}" ` +
      `data-focus-x="${cell.focus.x}" data-focus-y="${cell.focus.y}"` +
      `${caption.length > 0 ? ' data-has-caption="true"' : ""} style="${style}">`,
    '<div class="collage-media">',
    image,
    "</div>",
    ...captionBlock,
    "</figure>",
  ].join("");
}

export function renderCollageHtml(collage: Collage, options: RenderCollageOptions): string {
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
    `body { width: ${px(collage.width)}; height: ${px(collage.height)}; overflow: hidden;`,
    "  background: var(--studio-bg);",
    '  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", "Microsoft YaHei", sans-serif; }',
    ".collage { position: relative; width: " + px(collage.width) + "; height: " + px(collage.height) + ";",
    "  background: var(--studio-bg); }",
    ".collage-cell { position: absolute; overflow: hidden; margin: 0;",
    "  border-radius: var(--radius-control, 0px); background: var(--studio-quote-bg); }",
    ".collage-media { position: absolute; inset: 0; overflow: hidden; }",
    ".collage-media img { position: absolute; display: block; }",
    ".collage-caption { position: absolute; left: 0; right: 0; bottom: 0; margin: 0;",
    "  padding: 6px 10px; line-height: 1.35; text-align: center;",
    "  color: var(--studio-fg); background: var(--studio-quote-bg);",
    "  border-top: 1px solid var(--studio-rule);",
    "  overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }",
    "</style>",
    "</head>",
    `<body class="studio-theme-${collage.theme}">`,
    `<main class="collage studio-theme-${collage.theme}" data-preset="${collage.preset}"`,
    `  data-canvas="${collage.canvasRatio}" data-width="${collage.width}"`,
    `  data-height="${collage.height}" data-columns="${collage.columns}" data-rows="${collage.rows}"`,
    `  data-gutter="${collage.gutter}" data-padding="${collage.padding}"`,
    `  data-cells="${collage.cells.length}" data-theme="${collage.theme}">`,
    ...collage.cells.map((cell) => cellHtml(cell)),
    "</main>",
    "</body>",
    "</html>",
  ].join("\n");
}
