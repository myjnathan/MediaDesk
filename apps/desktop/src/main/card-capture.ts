import { createHash } from "node:crypto";
import { renderCardHtmlPages, type CardPage } from "../../../../packages/core/src/studio/card-renderer.ts";
import {
  renderQuoteCardHtml,
  type QuoteCard,
} from "../../../../packages/core/src/studio/quote-card.ts";
import {
  renderCodeCardHtml,
  type CodeCard,
} from "../../../../packages/core/src/studio/code-card.ts";
import {
  renderCollageHtml,
  type Collage,
} from "../../../../packages/core/src/studio/collage.ts";
import {
  renderMockupHtml,
  type Mockup,
} from "../../../../packages/core/src/studio/mockup.ts";
import type { FollowCardPlan } from "../../../../packages/core/src/studio/follow-card.ts";
import { renderFollowCardHtml } from "../../../../packages/core/src/studio/follow-card-render.ts";
import type { ChartCard } from "../../../../packages/core/src/studio/chart-card.ts";
import { renderChartCardHtml } from "../../../../packages/core/src/studio/chart-render.ts";
import type { StudioTheme, TokenMap } from "../../../../packages/core/src/studio/tokens.ts";
import type { CardCaptureFn } from "./studio.ts";

export interface CapturedImage {
  toDataURL(): string;
  getSize?(): { width: number; height: number };
  resize?(options: {
    width: number;
    height: number;
    quality?: "good" | "better" | "best";
  }): CapturedImage;
}

export interface OffscreenWindow {
  loadURL(url: string): Promise<void>;
  webContents: {
    capturePage(): Promise<CapturedImage>;
    executeJavaScript?(code: string): Promise<unknown>;
  };
  destroy(): void;
}

export interface ElectronCaptureModule {
  BrowserWindow: new (options: Record<string, unknown>) => OffscreenWindow;
}

const CAPTURE_WEB_PREFERENCES = Object.freeze({
  offscreen: true as const,
  contextIsolation: true as const,
  nodeIntegration: false as const,
  sandbox: true as const,
  webSecurity: true as const,
});

export function createElectronCardCapture(electron: ElectronCaptureModule): CardCaptureFn {
  // Share finished carousel pixels between preview and export, never source paths.
  // A different theme, image, text or scale produces a different key.
  const frames = new Map<string, string>();
  const budget = 24 * 1024 * 1024;
  let retained = 0;
  return async (html, page) => {
    const key = html.includes('<main class="card') ? createHash("sha256")
      .update(`${page.width}x${page.height}:${page.index}:`).update(html).digest("hex") : null;
    const hit = key && frames.get(key);
    if (key && hit) {
      frames.delete(key);
      frames.set(key, hit);
      return hit;
    }
    const window = new electron.BrowserWindow({
      width: page.width,
      height: page.height,
      show: false,
      webPreferences: { ...CAPTURE_WEB_PREFERENCES },
    });
    try {
      await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      // Only generated, local image cards need this check. Never interpolate
      // draft text into the script. Fail before a broken image reaches disk.
      if (html.includes("<img") && html.includes('<main class="card') && window.webContents.executeJavaScript) {
        const ready = await window.webContents.executeJavaScript(`(async () => {
          const images = Array.from(document.images);
          await Promise.all(images.map(image => image.decode()));
          return images.every(image => image.naturalWidth > 0 && image.naturalHeight > 0);
        })()`);
        if (!ready) throw new Error("Card image did not decode");
      }
      let image = await window.webContents.capturePage();
      // Retina display scale can inflate the captured bitmap; the caller asked
      // for exact page pixels, so pin the image to those dimensions.
      const size = typeof image.getSize === "function" ? image.getSize() : null;
      if (
        size &&
        (size.width !== page.width || size.height !== page.height) &&
        typeof image.resize === "function"
      ) {
        image = image.resize({ width: page.width, height: page.height, quality: "best" });
      }
      const png = image.toDataURL();
      if (key && png.length <= budget && !frames.has(key)) {
        frames.set(key, png);
        retained += png.length;
        for (const [id, value] of frames) {
          if (retained <= budget && frames.size <= 32) break;
          frames.delete(id);
          retained -= value.length;
        }
      }
      return png;
    } finally {
      window.destroy();
    }
  };
}

// A quote card is a single arbitrary-size page, so the same offscreen capture
// path that renders carousel pages also renders it at its native width/height.
export async function captureQuoteCard(
  card: QuoteCard,
  options: { theme: StudioTheme; tokens: TokenMap },
  capture: CardCaptureFn,
): Promise<string> {
  const html = renderQuoteCardHtml(card, options);
  return capture(html, { index: 0, width: card.width, height: card.height });
}

// A code card is also a single arbitrary-size page (auto width/height from the
// content), so it reuses the same offscreen capture at native pixel size.
export async function captureCodeCard(
  card: CodeCard,
  options: { theme: StudioTheme; tokens: TokenMap },
  capture: CardCaptureFn,
): Promise<string> {
  const html = renderCodeCardHtml(card, options);
  return capture(html, { index: 0, width: card.width, height: card.height });
}

// A collage is one arbitrary-size page (auto-height grows with the cell rows),
// so it uses the same native-pixel offscreen capture as the other cards.
export async function captureCollage(
  collage: Collage,
  options: { theme: StudioTheme; tokens: TokenMap },
  capture: CardCaptureFn,
): Promise<string> {
  const html = renderCollageHtml(collage, options);
  return capture(html, {
    index: 0,
    width: Math.round(collage.width),
    height: Math.round(collage.height),
  });
}

// A screenshot mockup is one arbitrary-size page pinned to its canvas preset,
// so it reuses the same native-pixel offscreen capture as the other cards.
export async function captureMockup(
  mockup: Mockup,
  options: { theme: StudioTheme; tokens: TokenMap },
  capture: CardCaptureFn,
): Promise<string> {
  const html = renderMockupHtml(mockup, options);
  return capture(html, {
    index: 0,
    width: Math.round(mockup.width),
    height: Math.round(mockup.height),
  });
}

// A data chart card is one arbitrary-size page pinned to its ratio preset, so it
// reuses the same native-pixel offscreen capture as the other cards.
export async function captureChartCard(
  card: ChartCard,
  options: { theme: StudioTheme; tokens: TokenMap },
  capture: CardCaptureFn,
): Promise<string> {
  const html = renderChartCardHtml(card, options);
  return capture(html, { index: 0, width: card.width, height: card.height });
}

// A follow card is one arbitrary-size page pinned to its preset, so it reuses
// the same native-pixel offscreen capture as the other share cards.
export async function captureFollowCard(
  card: FollowCardPlan,
  options: { theme: StudioTheme; tokens: TokenMap },
  capture: CardCaptureFn,
): Promise<string> {
  const html = renderFollowCardHtml(card, options);
  return capture(html, { index: 0, width: card.width, height: card.height });
}

export async function renderCardPagesToPng(
  pages: CardPage[],
  options: { theme: StudioTheme; tokens: TokenMap },
  capture: CardCaptureFn,
): Promise<string[]> {
  const htmls = renderCardHtmlPages(pages, options);
  const dataUrls: string[] = [];
  for (const [index, html] of htmls.entries()) {
    const page = pages[index]!;
    dataUrls.push(
      await capture(html, { index: page.index, width: page.width, height: page.height }),
    );
  }
  return dataUrls;
}
