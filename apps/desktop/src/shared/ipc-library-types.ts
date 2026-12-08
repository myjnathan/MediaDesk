import type {
  DraftGroupField,
  DraftRow,
  DraftSortRule,
  DraftViewDefinition,
  DraftViewFilter,
  DraftViewGroup,
  QueueSelectionResult,
} from "../../../../packages/core/src/library/index.ts";

export type {
  DraftGroupField,
  DraftRow,
  DraftRowStatus,
  DraftSortDirection,
  DraftSortField,
  DraftSortRule,
  DraftViewDefinition,
  DraftViewFilter,
  DraftViewGroup,
  DraftViewResult,
  LibraryCategoryLookup,
  QueueSelectionEntry,
  QueueSelectionResult,
  QueueSkipReason,
} from "../../../../packages/core/src/library/index.ts";

export interface LibraryRowsRequest {
  /** A built-in or saved view id; inline controls override its rules. */
  viewId?: string;
  filter?: DraftViewFilter;
  sort?: DraftSortRule[];
  groupBy?: DraftGroupField | null;
}

export interface LibraryRowsResponse {
  view: DraftViewDefinition;
  rows: DraftRow[];
  groups: DraftViewGroup[];
  total: number;
}

export interface LibraryViewSaveRequest {
  id?: string;
  name: string;
  filter?: DraftViewFilter;
  sort?: DraftSortRule[];
  groupBy?: DraftGroupField | null;
}

export interface LibraryViewSaveResponse {
  view: DraftViewDefinition;
  views: DraftViewDefinition[];
}

export interface LibraryViewListResponse {
  builtIns: DraftViewDefinition[];
  views: DraftViewDefinition[];
}

export interface LibraryViewDeleteRequest {
  id: string;
}

export interface LibraryViewDeleteResponse {
  id: string;
  views: DraftViewDefinition[];
}

export interface LibraryQueueSelectionRequest {
  draftIds: string[];
}

export type LibraryQueueSelectionResponse = QueueSelectionResult;
