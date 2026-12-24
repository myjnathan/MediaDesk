import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { DshChatArtifact } from "../shared/dsh-chat.ts";

const ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const MAX_PNG_BYTES = 6 * 1024 * 1024;

export interface SaveChatArtifactInput {
  readonly title: string;
  readonly width: number;
  readonly height: number;
  readonly png: Uint8Array;
}

function artifactDir(dataDir: string): string {
  return path.join(dataDir, "chat-artifacts");
}

/** Saves only host-rasterized PNG bytes under a generated ID; no model path reaches the filesystem. */
export function saveChatArtifact(dataDir: string, input: SaveChatArtifactInput): string {
  if (input.png.byteLength < 16 || input.png.byteLength > MAX_PNG_BYTES) throw new Error("Illustration PNG size is outside the supported range.");
  const dir = artifactDir(dataDir);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const id = randomUUID();
  const pending = path.join(dir, `${id}.png.tmp`);
  const target = path.join(dir, `${id}.png`);
  writeFileSync(pending, input.png, { mode: 0o600 });
  renameSync(pending, target);
  writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({
    id, kind: "image", title: input.title, mimeType: "image/png", width: input.width, height: input.height,
  }), { mode: 0o600 });
  return id;
}

export function readChatArtifact(dataDir: string, id: string): DshChatArtifact | null {
  if (!ID.test(id)) return null;
  try {
    const dir = artifactDir(dataDir);
    const meta = JSON.parse(readFileSync(path.join(dir, `${id}.json`), "utf8")) as Record<string, unknown>;
    const png = readFileSync(path.join(dir, `${id}.png`));
    if (png.byteLength < 16 || png.byteLength > MAX_PNG_BYTES || png.readUInt32BE(0) !== 0x89504e47
      || meta.id !== id || meta.kind !== "image" || meta.mimeType !== "image/png"
      || typeof meta.title !== "string" || !Number.isInteger(meta.width) || !Number.isInteger(meta.height)) return null;
    return {
      id, kind: "image", title: meta.title.slice(0, 80), mimeType: "image/png",
      width: meta.width as number, height: meta.height as number,
      dataUrl: `data:image/png;base64,${png.toString("base64")}`,
    };
  } catch {
    return null;
  }
}
