export const IDEAS_STORAGE_KEY = "ideas/ideas.json";
export const MAX_IDEA_TITLE = 200;
export const MAX_IDEA_NOTE = 4000;
export const MAX_IDEA_TAGS = 8;
export const MAX_TAG_LENGTH = 24;

export type IdeaStatus = "inbox" | "draft" | "scheduled";

export type IdeaErrorCode = "INVALID_PAYLOAD" | "NOT_FOUND" | "UNAVAILABLE";

export class IdeaError extends Error {
  readonly code: IdeaErrorCode;

  constructor(code: IdeaErrorCode, message: string) {
    super(message);
    this.name = "IdeaError";
    this.code = code;
  }
}

export interface Idea {
  id: string;
  title: string;
  note: string;
  tags: string[];
  status: IdeaStatus;
  draftId: string | null;
  scheduleItemId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IdeaQuery {
  tag?: string;
  status?: IdeaStatus;
  search?: string;
}

export interface CreateIdeaInput {
  title: string;
  note?: string;
  tags?: string[];
}
