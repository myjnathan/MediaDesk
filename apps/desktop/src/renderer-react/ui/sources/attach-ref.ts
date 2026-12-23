import type { AttachedRef } from "../../state/app-types.ts";
import type { FileRead, WikiTopic } from "./library-api.ts";
import { usableCount } from "./library-count.ts";

export function buildFileAttachedRef(file: FileRead): AttachedRef {
  return {
    id: `lib:${file.folder.id}/${file.relPath}`,
    label: file.name,
    text: (file.excerpt || file.note || file.name).slice(0, 1400),
    source: `授权文件夹《${file.folder.name}》 · ${file.relPath}`,
    folderIds: [file.folder.id],
  };
}

export function buildTopicAttachedRef(topic: WikiTopic): AttachedRef {
  const text = [
    `概览：${topic.overview}`,
    ...(topic.points.length > 0 ? [`要点：${topic.points.join("；")}`] : []),
    ...(topic.manualOpinion ? [`我的观点：${topic.manualOpinion}`] : []),
  ].join("\n").slice(0, 1400);
  return {
    id: `wiki:${topic.id}`,
    label: topic.title,
    text,
    source: `专题 Wiki《${topic.title}》 · ${usableCount(topic)} 份依据`,
    folderIds: [...new Set(topic.citations.map((citation) => citation.folderId))],
  };
}
