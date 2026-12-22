import type { SourceMemory } from "../../state/sources-memory.ts";
import { libraryApi, type BrowseResult, type FileRead, type WikiTopic } from "./library-api.ts";

export interface RestoredSources {
  browse: BrowseResult | null;
  file: FileRead | null;
  topic: WikiTopic | null;
}

export async function restoreSources(memory: SourceMemory): Promise<RestoredSources> {
  const restored: RestoredSources = { browse: null, file: null, topic: null };
  if (memory.browse) {
    try {
      restored.browse = await libraryApi.browse(memory.browse.folderId, memory.browse.relPath);
    } catch (error) {
      console.warn("无法恢复上次浏览目录", error);
    }
  }
  if (memory.file) {
    try {
      restored.file = await libraryApi.read(memory.file.folderId, memory.file.relPath);
    } catch (error) {
      console.warn("无法恢复上次资料文件", error);
    }
  }
  if (memory.topicId) {
    try {
      restored.topic = (await libraryApi.wikiRead(memory.topicId)).topic;
    } catch (error) {
      console.warn("无法恢复上次专题", error);
    }
  }
  return restored;
}
