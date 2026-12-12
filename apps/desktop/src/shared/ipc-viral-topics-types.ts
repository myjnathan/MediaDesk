import type {
  ViralCoverSizeKey,
  ViralDataset,
  ViralRunRecord,
  ViralTopicForm,
  ViralTopicSuggestion,
} from "../../../../packages/core/src/viral-topics/index.ts";

export interface ViralTopicsStateView {
  form: ViralTopicForm;
  dataset: ViralDataset;
  topics: ViralTopicSuggestion[];
  runs: ViralRunRecord[];
  totalCostUsd: number;
  balanceUsd: number | null;
  keyConfigured: boolean;
  keyPreview: string;
  source: "live" | "demo" | "empty";
  updatedAt: string;
}

export interface ViralSetKeyRequest {
  apiKey: string;
}

export interface ViralSetKeyResponse {
  keyConfigured: boolean;
  keyPreview: string;
}

export interface ViralCheckBalanceRequest {
  apiKey?: string;
}

export interface ViralCheckBalanceResponse {
  balanceUsd: number;
}

export interface ViralCollectRequest {
  form?: Partial<ViralTopicForm>;
}

export interface ViralCollectResponse {
  state: ViralTopicsStateView;
}

export interface ViralLoadDemoResponse {
  state: ViralTopicsStateView;
}

export interface ViralSynthesizeRequest {
  me?: string;
}

export interface ViralSynthesizeResponse {
  state: ViralTopicsStateView;
  provider: string;
}

export interface ViralGenerateCoverRequest {
  topicIndex: number;
  size?: ViralCoverSizeKey;
}

export interface ViralGenerateCoverResponse {
  assetId: string;
  fileUrl: string;
  size: ViralCoverSizeKey;
  provider: string;
}
