import { libraryApi, type WikiTopic } from "./library-api.ts";

export function usableCount(topic: WikiTopic): number {
  return topic.citations.filter((citation) => citation.status !== "offline").length;
}

export async function libraryTotalCount(): Promise<number> {
  const result = await libraryApi.search("");
  return result.hits.length;
}
