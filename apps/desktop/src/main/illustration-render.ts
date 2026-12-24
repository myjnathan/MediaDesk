import { randomUUID } from "node:crypto";
import { saveChatArtifact } from "./chat-artifacts.ts";
import { coverPresetDocument } from "./illustration-preset.ts";

export interface IllustrationRenderInput {
  readonly title: string;
  readonly html?: string;
  readonly subtitle?: string;
  readonly badge?: string;
  readonly theme?: string;
  readonly width?: number;
  readonly height?: number;
}

const CSP = "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

function illustrationDocument(input: IllustrationRenderInput): { title: string; width: number; height: number; document: string } {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const rawHtml = typeof input.html === "string" ? input.html.trim() : "";
  const width = input.width ?? 1080;
  const height = input.height ?? 1080;
  if (title.length < 1 || title.length > 80) throw new Error("title must be 1 to 80 characters");
  for (const [name, value, max] of [["subtitle", input.subtitle, 100], ["badge", input.badge, 40], ["theme", input.theme, 32]] as const) {
    if (value !== undefined && (typeof value !== "string" || value.length > max || value.includes("\0"))) throw new Error(`${name} must be at most ${max} characters`);
  }
  const html = rawHtml || coverPresetDocument({ title, subtitle: input.subtitle, badge: input.badge, theme: input.theme });
  if (html.length > 120_000 || html.includes("\0")) throw new Error("html must be at most 120000 characters");
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 128 || width > 1600 || height < 128 || height > 1600) {
    throw new Error("width and height must be integers from 128 to 1600");
  }
  const meta = `<meta http-equiv="Content-Security-Policy" content="${CSP}"><style>html,body{margin:0!important;width:${width}px;height:${height}px;overflow:hidden;background:#fff}canvas,img,svg{display:block}</style>`;
  let document: string;
  if (/<html[\s>]/i.test(html)) {
    document = /<head[\s>]/i.test(html) ? html.replace(/<head[^>]*>/i, match => `${match}${meta}`) : html.replace(/<html[^>]*>/i, match => `${match}<head>${meta}</head>`);
  } else if (/<body[\s>]/i.test(html)) {
    document = `<!doctype html><html><head>${meta}</head>${html}</html>`;
  } else {
    document = `<!doctype html><html><head>${meta}</head><body>${html}</body></html>`;
  }
  return { title, width, height, document };
}

/** Isolated Chromium rasterizer. Node and network are unavailable to the supplied drawing code. */
export async function renderIllustrationToArtifact(dataDir: string, input: IllustrationRenderInput): Promise<Record<string, unknown>> {
  const ready = illustrationDocument(input);
  const { BrowserWindow } = await import("electron");
  const win = new BrowserWindow({
    show: false, frame: false, width: ready.width, height: ready.height, useContentSize: true, backgroundColor: "#ffffff",
    webPreferences: {
      partition: `mediadesk-illustration-${randomUUID()}`, sandbox: true, nodeIntegration: false, contextIsolation: true,
      webSecurity: true, backgroundThrottling: false, webviewTag: false, devTools: false, spellcheck: false,
    },
  });
  try {
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", event => event.preventDefault());
    win.webContents.session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(ready.document)}`);
    await win.webContents.executeJavaScript("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
    const image = await win.webContents.capturePage({ x: 0, y: 0, width: ready.width, height: ready.height });
    if (image.isEmpty()) throw new Error("Chromium returned an empty illustration frame.");
    const artifactId = saveChatArtifact(dataDir, { title: ready.title, width: ready.width, height: ready.height, png: image.toPNG() });
    return { status: "rendered", artifactId, title: ready.title, width: ready.width, height: ready.height, mimeType: "image/png" };
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}
