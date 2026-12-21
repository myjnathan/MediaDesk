import type { Story } from "./art.ts";

export function pageLocked(story: Story, index: number): boolean {
  return Boolean(story.locks?.[index]);
}

export function setPageLock(story: Story, index: number, locked: boolean): Story {
  if (index < 0 || index >= story.pages.length) return story;
  const locks = story.pages.map((_, position) =>
    position === index ? locked : Boolean(story.locks?.[position]),
  );
  return { ...story, locks };
}

export function reorderPages(story: Story, index: number, delta: number): { story: Story; index: number } | null {
  const target = index + delta;
  if (index < 0 || index >= story.pages.length || target < 0 || target >= story.pages.length) {
    return null;
  }
  const pages = [...story.pages];
  const locks = story.pages.map((_, position) => Boolean(story.locks?.[position]));
  [pages[index], pages[target]] = [pages[target], pages[index]];
  [locks[index], locks[target]] = [locks[target], locks[index]];
  return { story: { ...story, pages, locks }, index: target };
}

export interface PageCommand {
  page: number | null;
  kind: "title" | "caption";
  value: string;
}

const PAGE_NUMERAL = /第([一二三四五1-5])页/;

export function parsePageCommand(text: string): PageCommand | null {
  const replace = text.match(/(?:标题|这句|文案)改[为成]?\s*(.+)/);
  if (!replace) return null;
  const value = replace[1].trim().replace(/^[“「]|[”」]$/g, "");
  if (!value) return null;
  const pageMatch = text.match(PAGE_NUMERAL);
  let page: number | null = null;
  if (pageMatch) {
    const raw = pageMatch[1];
    page = /^\d$/.test(raw) ? Number(raw) - 1 : "一二三四五".indexOf(raw);
  }
  const kind = /标题/.test(text) || !/文案|这句/.test(text) ? "title" : "caption";
  return { page, kind, value };
}
