import type { Idea, IdeaQuery } from "../../../../packages/core/src/ideas/index.ts";
import type { DraftTargetPlatform } from "../../../../packages/core/src/studio/draft-first.ts";
import type { ScheduleItem } from "../../../../packages/core/src/schedule/types.ts";
import type { WorkspaceDraft } from "./ipc-workspace-types.ts";

export type { Idea, IdeaStatus } from "../../../../packages/core/src/ideas/index.ts";

export type IdeaListRequest = IdeaQuery;

export interface IdeaListResponse {
  ideas: Idea[];
}

export interface IdeaCreateRequest {
  title: string;
  note?: string;
  tags?: string[];
}

export interface IdeaCreateResponse {
  idea: Idea;
  duplicateTitle: boolean;
}

export interface IdeaUpdateRequest {
  id: string;
  title?: string;
  note?: string;
  tags?: string[];
}

export interface IdeaUpdateResponse {
  idea: Idea;
}

export interface IdeaDeleteRequest {
  id: string;
}

export interface IdeaDeleteResponse {
  removed: boolean;
  ideas: Idea[];
}

export interface IdeaConvertRequest {
  id: string;
}

export interface IdeaConvertResponse {
  idea: Idea;
  draft: WorkspaceDraft;
}

export interface IdeaScheduleRequest {
  id: string;
  platform: DraftTargetPlatform;
}

export interface IdeaScheduleResponse {
  idea: Idea;
  item: ScheduleItem;
}
