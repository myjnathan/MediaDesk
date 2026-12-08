import type {
  HashtagAuditReport,
  HashtagPlatformProfile,
  HashtagPlatformProfileId,
  HashtagSet,
  HashtagUsageMap,
} from "../../../../packages/core/src/studio/hashtag-sets.ts";

export type {
  HashtagAuditCode,
  HashtagAuditReport,
  HashtagAuditWarning,
  HashtagPlatformProfile,
  HashtagPlatformProfileId,
  HashtagSet,
  HashtagUsageMap,
} from "../../../../packages/core/src/studio/hashtag-sets.ts";

export interface HashtagListView {
  sets: HashtagSet[];
  profiles: HashtagPlatformProfile[];
  usage: HashtagUsageMap;
}

export interface HashtagSaveRequest {
  id?: string;
  name: string;
  platform: HashtagPlatformProfileId;
  tags: string[];
}

export interface HashtagSaveResponse {
  set: HashtagSet;
}

export interface HashtagDeleteRequest {
  id: string;
}

export interface HashtagDeleteResponse {
  id: string;
  removed: boolean;
}

export interface HashtagAuditRequest {
  draftId?: string;
  markdown?: string;
  platform: HashtagPlatformProfileId;
}

export type HashtagAuditResponse = HashtagAuditReport;

export interface HashtagInsertRequest {
  draftId: string;
  setId: string;
  count?: number;
  remove?: boolean;
}

export interface HashtagInsertResponse {
  draftId: string;
  content: string;
  title: string;
  inserted: number;
  tags: string[];
  audit: HashtagAuditReport;
}
