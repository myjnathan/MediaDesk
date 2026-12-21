// Storage schema and tolerant reader for account-scoped Wiki documents.

import fs from "node:fs/promises";
import { isRecord, now } from "./creator-library-store.ts";

export interface StoredCitation {
  folderId: string;
  relPath: string;
  name: string;
  digest: string;
  excerpt: string;
  note?: string;
  addedAt: string;
  status?: "offline";
}

export interface StoredSourceAlert {
  id: string;
  topicId: string;
  folderId: string;
  relPath: string;
  name: string;
  previousDigest: string;
  digest: string;
  at: string;
  message: string;
}

export interface WikiHistory {
  at: string;
  kind: "created" | "opinion" | "refresh" | "revoked";
  summary: string;
  previousOpinion?: string;
}

export interface StoredTopic {
  id: string;
  title: string;
  overview: string;
  points: string[];
  manualOpinion: string;
  manualOpinionUpdatedAt: string | null;
  citations: StoredCitation[];
  excludedCitations: number;
  sourceAlerts: StoredSourceAlert[];
  createdAt: string;
  updatedAt: string;
  history: WikiHistory[];
}

export interface WikiDoc {
  version: 1;
  topics: StoredTopic[];
}

const VERSION = 1;

function isCitation(value: unknown): value is StoredCitation {
  return isRecord(value) && typeof value.folderId === "string" && typeof value.relPath === "string" && typeof value.name === "string" && typeof value.digest === "string" && typeof value.excerpt === "string";
}

function isAlert(value: unknown): value is StoredSourceAlert {
  return isRecord(value) && typeof value.id === "string" && typeof value.folderId === "string" && typeof value.relPath === "string" && typeof value.digest === "string";
}

function isHistory(value: unknown): value is WikiHistory {
  return isRecord(value) && typeof value.at === "string" && typeof value.kind === "string" && typeof value.summary === "string";
}

function emptyDoc(): WikiDoc {
  return { version: VERSION, topics: [] };
}

export async function readWikiDoc(file: string): Promise<WikiDoc> {
  let raw: string;
  try {
    raw = await fs.readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyDoc();
    throw new Error("无法读取本地专题库");
  }
  if (raw.trim().length === 0) return emptyDoc();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("本地专题库不是有效的 JSON");
  }
  if (!isRecord(parsed) || parsed.version !== VERSION || !Array.isArray(parsed.topics)) {
    throw new Error("本地专题库格式无效");
  }
  const doc = emptyDoc();
  for (const item of parsed.topics) {
    if (!isRecord(item) || typeof item.id !== "string" || typeof item.title !== "string") continue;
    doc.topics.push({
      id: item.id,
      title: item.title,
      overview: typeof item.overview === "string" ? item.overview : "",
      points: Array.isArray(item.points) ? item.points.filter((point): point is string => typeof point === "string") : [],
      manualOpinion: typeof item.manualOpinion === "string" ? item.manualOpinion : "",
      manualOpinionUpdatedAt: typeof item.manualOpinionUpdatedAt === "string" ? item.manualOpinionUpdatedAt : null,
      citations: Array.isArray(item.citations) ? item.citations.filter(isCitation).map((citation) => ({
        folderId: citation.folderId, relPath: citation.relPath, name: citation.name, digest: citation.digest,
        excerpt: citation.excerpt, ...(typeof citation.note === "string" ? { note: citation.note } : {}),
        addedAt: typeof citation.addedAt === "string" ? citation.addedAt : now(),
        ...(citation.status === "offline" ? { status: "offline" as const } : {}),
      })) : [],
      excludedCitations: typeof item.excludedCitations === "number" ? item.excludedCitations : 0,
      sourceAlerts: Array.isArray(item.sourceAlerts) ? item.sourceAlerts.filter(isAlert) : [],
      createdAt: typeof item.createdAt === "string" ? item.createdAt : now(),
      updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : now(),
      history: Array.isArray(item.history) ? item.history.filter(isHistory) : [],
    });
  }
  return doc;
}
