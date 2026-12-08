import type { DraftTargetPlatform } from "../../../../packages/core/src/studio/draft-first.ts";
import type { UtmLinkChange, UtmPreset, UtmWarning } from "../../../../packages/core/src/studio/utm.ts";

export type { UtmLinkChange, UtmPreset, UtmWarning } from "../../../../packages/core/src/studio/utm.ts";

export interface StudioUtmConfigGetRequest {
  platform?: DraftTargetPlatform;
}

export interface StudioUtmConfigGetResponse {
  presets: UtmPreset[];
}

export interface StudioUtmConfigSaveRequest {
  platform: DraftTargetPlatform;
  enabled: boolean;
  source?: string;
  medium?: string;
  campaign?: string;
  term?: string;
  content?: string;
}

export interface StudioUtmConfigSaveResponse {
  preset: UtmPreset;
}

export interface StudioUtmPreviewRequest {
  draftId?: string;
  markdown?: string;
  title?: string;
  platform: DraftTargetPlatform;
}

export interface StudioUtmPreviewResponse {
  platform: DraftTargetPlatform;
  enabled: boolean;
  links: UtmLinkChange[];
  warnings: UtmWarning[];
}
