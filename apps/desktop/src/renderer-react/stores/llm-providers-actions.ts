import type {
  EndpointLatency,
  FetchedModel,
  ParsedCcSwitchImport,
} from "../../../../../packages/core/src/llm/index.ts";
import type {
  LlmFetchModelsResponse,
  LlmProbeResult,
  LlmSpeedtestResponse,
} from "../../shared/ipc-contract.ts";
import { headersRecordFromRows, type ProviderEditorDraft } from "../domain/llm-provider-draft.ts";
import { call } from "../ipc.ts";

export async function probeDraftIpc(
  editingId: string | null,
  draft: ProviderEditorDraft,
): Promise<LlmProbeResult> {
  return call<LlmProbeResult>("llm:test-connection", {
    ...(editingId ? { providerId: editingId } : {}),
    ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : {}),
    model: draft.model.trim(),
    baseUrl: draft.baseUrl.trim(),
    apiFormat: draft.apiFormat,
    customHeaders: headersRecordFromRows(draft.customHeaders),
  });
}

export async function speedtestDraftIpc(
  draft: ProviderEditorDraft,
): Promise<{ map: Record<string, EndpointLatency>; fastestUrl: string | null; count: number }> {
  const urls = Array.from(new Set([draft.baseUrl.trim(), ...draft.endpoints].filter(Boolean)));
  const response = await call<LlmSpeedtestResponse>("llm:speedtest-endpoints", { urls });
  const map: Record<string, EndpointLatency> = {};
  for (const entry of response.results) map[entry.url] = entry;
  return { map, fastestUrl: response.fastestUrl, count: urls.length };
}

export async function fetchDraftModelsIpc(
  editingId: string | null,
  draft: ProviderEditorDraft,
): Promise<{ models: FetchedModel[]; endpoint: string }> {
  return call<LlmFetchModelsResponse>("llm:fetch-models", {
    ...(editingId ? { providerId: editingId } : {}),
    baseUrl: draft.baseUrl.trim(),
    ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : {}),
    apiFormat: draft.apiFormat,
    customHeaders: headersRecordFromRows(draft.customHeaders),
  });
}

export async function parseCcSwitchImportIpc(input: string): Promise<ParsedCcSwitchImport> {
  return call<ParsedCcSwitchImport>("llm:import-ccswitch", { input });
}
