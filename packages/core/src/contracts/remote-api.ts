export type RemoteDraftStatus = "draft" | "pushed";

export interface RemoteBriefing {
  id: string;
  generatedAt: string;
  summary: string;
  model: string;
  sourceCount: number;
  status: string;
}

export interface RemoteDraft {
  id: string;
  title: string;
  markdown: string;
  status: RemoteDraftStatus;
  source: string;
  createdAt: string;
  updatedAt: string;
}

export type RemoteSubagentState =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled";

export interface RemoteSubagent {
  id: string;
  type: string;
  state: RemoteSubagentState;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
  result?: unknown;
  progress?: string[];
}

export interface RemotePlatformSnapshot {
  platform: string;
  accountName?: string;
  followers?: number;
  viewsLast7d?: number;
  syncedAt?: string;
}
