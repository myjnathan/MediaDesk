export interface MarkdownImageRef {
  alt: string;
  src: string;
  resolved: boolean;
}

const IMAGE_PATTERN = /!\[([^\]]*)\]\(([^)\s]+)\)/g;

export function scanMarkdownImages(markdown: string): MarkdownImageRef[] {
  const refs: MarkdownImageRef[] = [];
  for (const match of markdown.matchAll(IMAGE_PATTERN)) {
    const src = (match[2] ?? "").trim();
    refs.push({
      alt: match[1] ?? "",
      src,
      resolved: src.toLowerCase().startsWith("https://"),
    });
  }
  return refs;
}
