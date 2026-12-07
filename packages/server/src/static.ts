import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { IncomingMessage, ServerResponse } from "node:http";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".txt": "text/plain; charset=utf-8",
};

const NO_STORE_FILES = new Set(["index.html", "sw.js", "manifest.webmanifest"]);

export interface StaticFile {
  filePath: string;
  contentType: string;
  cacheControl: string;
}

export function defaultPwaDir(): string {
  return fileURLToPath(new URL("./pwa/", import.meta.url));
}

export function resolveStaticFile(pwaDir: string, urlPath: string): StaticFile | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes("\0") || decoded.includes("\\")) return null;
  const relative = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
  if (relative.length === 0) return null;
  const segments = relative.split("/");
  if (segments.some((segment) => segment === ".." || segment === "." || segment.length === 0)) {
    return null;
  }
  const extension = path.extname(relative).toLowerCase();
  const contentType = CONTENT_TYPES[extension];
  if (!contentType) return null;
  const root = path.resolve(pwaDir);
  const filePath = path.resolve(root, relative);
  if (!filePath.startsWith(`${root}${path.sep}`)) return null;
  return {
    filePath,
    contentType,
    cacheControl: NO_STORE_FILES.has(relative)
      ? "no-store"
      : "public, max-age=3600",
  };
}

export function serveStaticFile(
  req: IncomingMessage,
  res: ServerResponse,
  file: StaticFile,
): boolean {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file.filePath);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;

  res.writeHead(200, {
    "Content-Type": file.contentType,
    "Content-Length": stat.size,
    "Cache-Control": file.cacheControl,
    "X-Content-Type-Options": "nosniff",
  });
  if (req.method === "HEAD") {
    res.end();
    return true;
  }
  const stream = fs.createReadStream(file.filePath);
  stream.on("error", () => {
    res.destroy();
  });
  stream.pipe(res);
  return true;
}
