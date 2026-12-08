import type { DraftRecord } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import type { MarketingNodeView } from "../../../../packages/core/src/marketing-calendar/nodes.ts";
import type { ScheduleItem, UpcomingSlot } from "../../../../packages/core/src/schedule/types.ts";

export type {
  MarketingNode,
  MarketingNodeKind,
  MarketingNodeStatus,
  MarketingNodeView,
} from "../../../../packages/core/src/marketing-calendar/nodes.ts";

export interface CalendarListNodesRequest {
  timezone?: string;
  leadDays?: number;
  from?: string;
  to?: string;
}

export interface CalendarListNodesResponse {
  timezone: string;
  today: string;
  from: string;
  to: string;
  nodes: MarketingNodeView[];
}

export interface CalendarCreateDraftRequest {
  templateId: string;
  nodeDate: string;
  title?: string;
  timezone?: string;
}

export interface CalendarCreateDraftResponse {
  draft: DraftRecord;
  text: string;
  nodeDate: string;
  timezone: string;
}

export interface CalendarScheduleNodeRequest {
  nodeDate: string;
  platform: string;
  templateId?: string;
  draftId?: string;
  title?: string;
  leadDays?: number;
  timezone?: string;
}

export interface CalendarScheduleNodeResponse {
  scheduled: boolean;
  item: ScheduleItem | null;
  slot: UpcomingSlot | null;
  guardrail: string | null;
  targetDate: string;
}
