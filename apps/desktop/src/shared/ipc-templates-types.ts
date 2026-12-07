import type { TemplateRecord } from "../../../../packages/core/src/templates/index.ts";

export type { TemplateRecord } from "../../../../packages/core/src/templates/index.ts";

export interface TemplatesListResponse {
  templates: TemplateRecord[];
}

export interface TemplateSaveRequest {
  id?: string;
  name?: string;
  body: string;
  description?: string;
}

export interface TemplateSaveResponse {
  template: TemplateRecord;
}

export interface TemplateDeleteRequest {
  id: string;
}

export interface TemplateDeleteResponse {
  id: string;
  removed: boolean;
}

export interface TemplateResolveRequest {
  template: string;
  title?: string;
  platform?: string;
  selection?: string;
  timeZone?: string;
}

export interface TemplateResolveResponse {
  text: string;
  unknownVariables: string[];
  cursorOffset: number | null;
  timeZone: string;
}
