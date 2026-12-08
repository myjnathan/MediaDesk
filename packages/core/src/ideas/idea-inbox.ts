import {
  IdeaError,
  MAX_IDEA_NOTE,
  MAX_IDEA_TAGS,
  MAX_IDEA_TITLE,
  MAX_TAG_LENGTH,
  type CreateIdeaInput,
  type Idea,
  type IdeaQuery,
} from "./types.ts";

export function normalizeTitle(value: unknown): string {
  if (typeof value !== "string") {
    throw new IdeaError("INVALID_PAYLOAD", "idea title must be a string");
  }
  const title = value.trim();
  if (title.length === 0) {
    throw new IdeaError("INVALID_PAYLOAD", "idea title is required");
  }
  if (title.length > MAX_IDEA_TITLE) {
    throw new IdeaError("INVALID_PAYLOAD", `idea title exceeds ${MAX_IDEA_TITLE} characters`);
  }
  return title;
}

export function normalizeNote(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") {
    throw new IdeaError("INVALID_PAYLOAD", "idea note must be a string");
  }
  const note = value.trim();
  if (note.length > MAX_IDEA_NOTE) {
    throw new IdeaError("INVALID_PAYLOAD", `idea note exceeds ${MAX_IDEA_NOTE} characters`);
  }
  return note;
}

export function normalizeTags(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw new IdeaError("INVALID_PAYLOAD", "idea tags must be an array");
  }
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (typeof raw !== "string") {
      throw new IdeaError("INVALID_PAYLOAD", "each idea tag must be a string");
    }
    const tag = raw.trim();
    if (tag.length === 0) continue;
    if (tag.length > MAX_TAG_LENGTH) {
      throw new IdeaError("INVALID_PAYLOAD", `idea tag exceeds ${MAX_TAG_LENGTH} characters`);
    }
    // toLowerCase only folds Latin case; CJK tags pass through unchanged.
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length > MAX_IDEA_TAGS) {
      throw new IdeaError("INVALID_PAYLOAD", `at most ${MAX_IDEA_TAGS} tags are allowed`);
    }
  }
  return tags;
}

export function createIdea(input: CreateIdeaInput, at: string, id: string): Idea {
  return {
    id,
    title: normalizeTitle(input.title),
    note: normalizeNote(input.note),
    tags: normalizeTags(input.tags),
    status: "inbox",
    draftId: null,
    scheduleItemId: null,
    createdAt: at,
    updatedAt: at,
  };
}

export function listIdeas(ideas: readonly Idea[], query: IdeaQuery = {}): Idea[] {
  const tag = typeof query.tag === "string" ? query.tag.trim().toLowerCase() : "";
  const search = typeof query.search === "string" ? query.search.trim().toLowerCase() : "";
  const status = query.status;
  return ideas
    .filter((idea) => {
      if (status && idea.status !== status) return false;
      if (tag && !idea.tags.some((entry) => entry.toLowerCase() === tag)) return false;
      if (search && !`${idea.title}\n${idea.note}`.toLowerCase().includes(search)) return false;
      return true;
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}
