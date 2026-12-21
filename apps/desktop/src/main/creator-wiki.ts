// Account-scoped progressive Wiki. Every topic carries three reading layers
// (概览 / 要点 / 原文依据) plus a protected author-owned 我的观点 that automated
// refreshes and source corrections never overwrite. Source corrections are
// detected by SHA-256 digest and deduplicated per topic/source/digest. Revoked
// or unavailable sources are excluded from layers, references and search.

import crypto from "node:crypto";
import path from "node:path";
import {
  accountLocation,
  assertNoSymlinks,
  hasControl,
  isRecord,
  now,
  parseAccountId,
  withLock,
  writeJsonStore,
  type StoreLocation,
} from "./creator-library-store.ts";
import { creatorLibrary } from "./creator-library.ts";
import { matchesQuery } from "./creator-wiki-query.ts";

import { readWikiDoc, type StoredCitation, type StoredTopic, type WikiDoc } from "./creator-wiki-store.ts";

interface ReferenceItem {
  kind: "file" | "wiki";
  id: string;
  name: string;
  title: string;
  subtitle: string;
  excerpt: string;
  localText: string;
  reference: string;
  folderId?: string;
  relPath?: string;
  topicId?: string;
  digest?: string;
  note?: string;
  mediaKind?: string;
  folderIds?: string[];
}

function wikiLocation(dataDir: string, accountId: string | null): StoreLocation {
  return accountLocation(dataDir, "wiki.json", accountId);
}

function cleanTitle(value: unknown): string {
  if (typeof value !== "string") throw new Error("请填写专题名称");
  if (hasControl(value)) throw new Error("专题名称包含控制字符");
  const title = value.trim();
  if (title.length === 0 || Array.from(title).length > 60) throw new Error("专题名称请控制在 1 至 60 个字以内");
  return title;
}

function cleanOpinion(value: unknown): string {
  if (typeof value !== "string") throw new Error("请填写我的观点");
  if (Array.from(value).length > 2000) throw new Error("我的观点请控制在 2000 字以内");
  const text = value.replace(/\r\n?/g, "\n").trim();
  if (Array.from(text).some((char) => {
    const code = char.charCodeAt(0);
    return (code < 32 && char !== "\n" && char !== "\t") || code === 127;
  })) {
    throw new Error("我的观点包含控制字符");
  }
  return text;
}

function deriveLayers(citations: StoredCitation[]): { overview: string; points: string[] } {
  const usable = citations.filter((citation) => citation.status !== "offline");
  if (usable.length === 0) {
    return {
      overview: citations.length > 0
        ? "原文依据暂时离线，重新连接后会恢复核对。"
        : "尚未关联可用原文依据。写下你的观点，或从授权资料中添加依据。",
      points: [],
    };
  }
  const points = usable.slice(0, 4).map((citation) => {
    const snippet = (citation.excerpt || citation.note || "仅记录文件摘要，暂无可读正文。").replace(/\s+/g, " ").trim().slice(0, 80);
    return `${citation.name}：${snippet}`;
  });
  const first = usable[0]!;
  const lead = (first.excerpt || first.note || first.name).replace(/\s+/g, " ").trim().split(/(?<=[。！？.!?])/)[0] ?? first.name;
  return { overview: `已关联 ${usable.length} 份可用依据；首要来源《${first.name}》指出：${lead.slice(0, 80)}`, points };
}

function requireTopic(doc: WikiDoc, topicId: unknown): StoredTopic {
  if (typeof topicId !== "string" || topicId.length === 0) throw new Error("请选择专题");
  const topic = doc.topics.find((item) => item.id === topicId);
  if (!topic) throw new Error("未找到该专题");
  return topic;
}

function viewTopic(topic: StoredTopic, folders: Map<string, string>) {
  const citations = topic.citations
    .filter((citation) => folders.has(citation.folderId))
    .map((citation) => ({ ...citation, folderName: folders.get(citation.folderId)! }));
  return {
    id: topic.id,
    title: topic.title,
    overview: topic.overview,
    points: [...topic.points],
    manualOpinion: topic.manualOpinion,
    manualOpinionUpdatedAt: topic.manualOpinionUpdatedAt,
    citations,
    offlineCitations: citations.filter((citation) => citation.status === "offline").length,
    excludedCitations: topic.excludedCitations + (topic.citations.length - citations.length),
    sourceAlerts: topic.sourceAlerts.filter((alert) => folders.has(alert.folderId)).map((alert) => ({ ...alert })),
    createdAt: topic.createdAt,
    updatedAt: topic.updatedAt,
  };
}

async function activeFolderNames(dataDir: string, accountId: string | null): Promise<Map<string, string>> {
  const result = (await creatorLibrary(dataDir, { op: "folders", accountId })) as { folders?: Array<{ id?: unknown; name?: unknown }> };
  const map = new Map<string, string>();
  for (const folder of Array.isArray(result.folders) ? result.folders : []) {
    if (typeof folder.id === "string" && typeof folder.name === "string") map.set(folder.id, folder.name);
  }
  return map;
}

async function syncTopic(dataDir: string, accountId: string | null, topic: StoredTopic): Promise<{ changed: boolean; alertsAdded: number }> {
  const folders = await activeFolderNames(dataDir, accountId);
  const kept: StoredCitation[] = [];
  let alertsAdded = 0;
  let dropped = 0;
  let offline = 0;
  let changed = false;
  for (const citation of topic.citations) {
    if (!folders.has(citation.folderId)) {
      // Revoked folder: removed from derived Wiki content and excluded.
      dropped += 1;
      changed = true;
      continue;
    }
    try {
      const read = (await creatorLibrary(dataDir, { op: "read", folderId: citation.folderId, relPath: citation.relPath, accountId })) as {
        name?: string; digest?: string; excerpt?: string; note?: string;
      };
      if (typeof read.digest !== "string") throw new Error("来源缺少摘要");
      const at = now();
      if (citation.status === "offline") {
        delete citation.status;
        changed = true;
      }
      if (read.digest !== citation.digest) {
        const alertId = `${topic.id}|${citation.folderId}/${citation.relPath}|${read.digest}`;
        if (!topic.sourceAlerts.some((item) => item.id === alertId)) {
          topic.sourceAlerts.push({
            id: alertId, topicId: topic.id, folderId: citation.folderId, relPath: citation.relPath,
            name: citation.name, previousDigest: citation.digest, digest: read.digest, at,
            message: `来源已更正：${citation.name} 的内容已更新，原摘要与我的观点已保留。`,
          });
          alertsAdded += 1;
        }
        citation.digest = read.digest;
        citation.excerpt = typeof read.excerpt === "string" ? read.excerpt : citation.excerpt;
        if (typeof read.note === "string") citation.note = read.note;
        else delete citation.note;
        if (typeof read.name === "string" && read.name.length > 0) citation.name = read.name;
        changed = true;
      } else if (typeof read.excerpt === "string" && read.excerpt !== citation.excerpt) {
        citation.excerpt = read.excerpt;
        changed = true;
      }
      kept.push(citation);
    } catch {
      // Still-authorized folder is temporarily offline/unavailable: keep the
      // citation with an offline status instead of permanently excluding it.
      if (citation.status !== "offline") {
        citation.status = "offline";
        changed = true;
      }
      offline += 1;
      kept.push(citation);
    }
  }
  if (dropped > 0) {
    topic.citations = kept;
    topic.excludedCitations += dropped;
  }
  if (changed) {
    const layers = deriveLayers(topic.citations);
    topic.overview = layers.overview;
    topic.points = layers.points;
    const at = now();
    topic.updatedAt = at;
    if (alertsAdded > 0 || dropped > 0 || offline > 0) {
      const summary = dropped > 0
        ? `核对来源：${alertsAdded} 处更正，${dropped} 份依据因撤权移除`
        : offline > 0
          ? `核对来源：${alertsAdded} 处更正，${offline} 份依据暂离线`
          : `核对来源：${alertsAdded} 处更正`;
      topic.history.unshift({ at, kind: dropped > 0 ? "revoked" : "refresh", summary });
    }
  }
  return { changed, alertsAdded };
}

async function withWiki<T>(
  dataDir: string,
  action: Record<string, unknown>,
  task: (doc: WikiDoc, accountId: string | null, save: () => Promise<void>) => Promise<T>,
): Promise<T> {
  if (!isRecord(action)) throw new Error("专题操作无效");
  const accountId = parseAccountId(action.accountId);
  const location = wikiLocation(dataDir, accountId);
  return withLock(location.file, async () => {
    await assertNoSymlinks(location);
    const doc = await readWikiDoc(location.file);
    return task(doc, accountId, () => writeJsonStore(location, doc));
  });
}

export async function creatorWiki(dataDir: string, action: Record<string, unknown>): Promise<unknown> {
  if (!isRecord(action)) throw new Error("专题操作无效");
  const op = action.op;
  if (op === "list") {
    return withWiki(dataDir, action, async (doc, accountId, save) => {
      let mutated = false;
      for (const topic of doc.topics) if ((await syncTopic(dataDir, accountId, topic)).changed) mutated = true;
      if (mutated) await save();
      const folders = await activeFolderNames(dataDir, accountId);
      return { topics: doc.topics.map((topic) => viewTopic(topic, folders)) };
    });
  }
  if (op === "read") {
    return withWiki(dataDir, action, async (doc, accountId, save) => {
      const topic = requireTopic(doc, action.topicId);
      if ((await syncTopic(dataDir, accountId, topic)).changed) await save();
      const folders = await activeFolderNames(dataDir, accountId);
      return { topic: viewTopic(topic, folders) };
    });
  }
  if (op === "refresh") {
    return withWiki(dataDir, action, async (doc, accountId, save) => {
      const topic = requireTopic(doc, action.topicId);
      const result = await syncTopic(dataDir, accountId, topic);
      if (result.changed) await save();
      const folders = await activeFolderNames(dataDir, accountId);
      return { topic: viewTopic(topic, folders), alertsAdded: result.alertsAdded };
    });
  }
  if (op === "create") {
    return withWiki(dataDir, action, async (doc, accountId, save) => {
      const title = cleanTitle(action.title);
      const rawSources = action.sources === undefined ? [] : action.sources;
      if (!Array.isArray(rawSources)) throw new Error("依据列表无效");
      if (rawSources.length > 12) throw new Error("最多关联 12 份原文依据");
      const seen = new Set<string>();
      const citations: StoredCitation[] = [];
      for (const raw of rawSources) {
        if (!isRecord(raw) || typeof raw.folderId !== "string" || typeof raw.relPath !== "string") throw new Error("依据路径无效");
        const key = `${raw.folderId}/${raw.relPath}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const read = (await creatorLibrary(dataDir, { op: "read", folderId: raw.folderId, relPath: raw.relPath, accountId })) as {
          name?: string; relPath?: string; digest?: string; excerpt?: string; note?: string;
        };
        if (typeof read.digest !== "string") throw new Error("无法读取所选依据");
        citations.push({
          folderId: raw.folderId,
          relPath: typeof read.relPath === "string" ? read.relPath : raw.relPath,
          name: typeof read.name === "string" ? read.name : path.posix.basename(raw.relPath),
          digest: read.digest,
          excerpt: typeof read.excerpt === "string" ? read.excerpt : "",
          ...(typeof read.note === "string" ? { note: read.note } : {}),
          addedAt: now(),
        });
      }
      const manualOpinion = action.manualOpinion === undefined ? "" : cleanOpinion(action.manualOpinion);
      const at = now();
      const layers = deriveLayers(citations);
      const topic: StoredTopic = {
        id: `wk_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`,
        title, overview: layers.overview, points: layers.points, manualOpinion,
        manualOpinionUpdatedAt: manualOpinion ? at : null, citations, excludedCitations: 0,
        sourceAlerts: [], createdAt: at, updatedAt: at,
        history: [{ at, kind: "created", summary: `创建专题并关联 ${citations.length} 份依据` }],
      };
      doc.topics.unshift(topic);
      await save();
      return { topic: viewTopic(topic, await activeFolderNames(dataDir, accountId)) };
    });
  }
  if (op === "opinion") {
    return withWiki(dataDir, action, async (doc, accountId, save) => {
      const topic = requireTopic(doc, action.topicId);
      const next = cleanOpinion(action.text);
      if (next === topic.manualOpinion) return { topic: viewTopic(topic, await activeFolderNames(dataDir, accountId)) };
      const at = now();
      topic.history.unshift({ at, kind: "opinion", summary: next ? "更新我的观点" : "清空我的观点", previousOpinion: topic.manualOpinion });
      topic.manualOpinion = next;
      topic.manualOpinionUpdatedAt = next ? at : null;
      topic.updatedAt = at;
      await save();
      return { topic: viewTopic(topic, await activeFolderNames(dataDir, accountId)) };
    });
  }
  if (op === "recall") {
    return withWiki(dataDir, action, async (doc, accountId, save) => {
      if (action.query !== undefined && action.query !== null && typeof action.query !== "string") throw new Error("搜索关键词无效");
      const query = typeof action.query === "string" ? action.query.trim() : "";
      if (query.length > 100) throw new Error("搜索关键词过长");
      let mutated = false;
      for (const topic of doc.topics) if ((await syncTopic(dataDir, accountId, topic)).changed) mutated = true;
      if (mutated) await save();
      const folders = await activeFolderNames(dataDir, accountId);
      const lines: string[] = [];
      const citations: Array<Record<string, unknown>> = [];
      let used = 0;
      for (const topic of doc.topics) {
        if (topic.excludedCitations > 0 && topic.citations.length === 0) continue;
        const view = viewTopic(topic, folders);
        const usable = view.citations.filter((citation) => citation.status !== "offline");
        const haystack = [
          view.title, view.overview, view.points.join(" "), view.manualOpinion,
          ...usable.flatMap((citation) => [citation.name, citation.relPath, citation.excerpt, citation.note ?? ""]),
        ].join("\n");
        if (!matchesQuery(haystack, query)) continue;
        const line = [
          `专题 Wiki《${view.title}》`,
          `概览：${view.overview}`,
          ...(view.points.length > 0 ? [`要点：${view.points.join("；")}`] : []),
          view.manualOpinion ? `我的观点：${view.manualOpinion}` : "",
        ].filter(Boolean).join("\n");
        if (lines.length > 0 && used + line.length > 600) break;
        lines.push(line);
        used += line.length + 2;
        citations.push({
          topicId: view.id, title: view.title, citations: usable.length,
          ...(view.manualOpinion ? { opinion: view.manualOpinion } : {}),
        });
        if (lines.length >= 4) break;
      }
      return { query, text: lines.join("\n\n").slice(0, 600), citations };
    });
  }
  if (op === "references") {
    return withWiki(dataDir, action, async (doc, accountId, save) => {
      if (action.query !== undefined && action.query !== null && typeof action.query !== "string") throw new Error("搜索关键词无效");
      const query = typeof action.query === "string" ? action.query.trim() : "";
      if (query.length > 100) throw new Error("搜索关键词过长");
      let mutated = false;
      for (const topic of doc.topics) if ((await syncTopic(dataDir, accountId, topic)).changed) mutated = true;
      if (mutated) await save();
      const folders = await activeFolderNames(dataDir, accountId);
      const search = (await creatorLibrary(dataDir, { op: "search", query, accountId })) as {
        hits?: Array<{ folderId: string; folderName: string; relPath: string; name: string; mediaKind?: string; excerpt?: string; note?: string; digest?: string }>;
      };
      const references: ReferenceItem[] = [];
      for (const hit of Array.isArray(search.hits) ? search.hits : []) {
        if (references.length >= 20) break;
        const excerpt = typeof hit.excerpt === "string" ? hit.excerpt : "";
        const note = typeof hit.note === "string" ? hit.note : undefined;
        references.push({
          kind: "file", id: `${hit.folderId}/${hit.relPath}`, folderId: hit.folderId, relPath: hit.relPath,
          name: hit.name, title: hit.name, subtitle: `授权文件夹 · ${hit.relPath}`,
          excerpt, ...(note ? { note } : {}), ...(hit.digest ? { digest: hit.digest } : {}),
          mediaKind: hit.mediaKind ?? "other",
          localText: (excerpt || note || `${hit.name}（${hit.mediaKind ?? "file"}，暂无文字摘录）`).slice(0, 1400),
          reference: `授权文件夹《${hit.folderName}》 · ${hit.relPath}${hit.digest ? ` · SHA-256 ${hit.digest.slice(0, 12)}` : ""}`,
        });
      }
      for (const topic of doc.topics) {
        if (topic.excludedCitations > 0 && topic.citations.length === 0) continue;
        if (references.length >= 40) break;
        const view = viewTopic(topic, folders);
        const usable = view.citations.filter((citation) => citation.status !== "offline");
        const haystack = [
          view.title, view.overview, view.points.join(" "), view.manualOpinion,
          ...usable.flatMap((citation) => [citation.name, citation.relPath, citation.excerpt, citation.note ?? ""]),
        ].join("\n");
        if (!matchesQuery(haystack, query)) continue;
        const localText = [
          `概览：${view.overview}`,
          ...(view.points.length > 0 ? [`要点：${view.points.join("；")}`] : []),
          view.manualOpinion ? `我的观点：${view.manualOpinion}` : "",
        ].filter(Boolean).join("\n").slice(0, 1400);
        references.push({
          kind: "wiki", id: view.id, topicId: view.id, name: view.title, title: view.title,
          subtitle: `专题 Wiki · ${usable.length} 份依据`, excerpt: view.overview, localText,
          folderIds: [...new Set(usable.map((citation) => citation.folderId))],
          reference: `专题 Wiki《${view.title}》 · 依据 ${usable.length} 份`,
        });
      }
      return { query, references };
    });
  }
  throw new Error("未知的专题操作");
}
