import type { WikiTopic } from "./library-api.ts";

export function usableCount(topic: WikiTopic): number {
  return topic.citations.filter((citation) => citation.status !== "offline").length;
}
