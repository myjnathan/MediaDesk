// Renderer-safe automation DTOs. Only the pure catalog and data shapes are
// re-exported here; the engine, store and executors stay in the shell because
// they hash content and capture cards.
export type {
  AutomationActionDefinition,
  AutomationActionId,
  AutomationActionKind,
  AutomationActionOutcome,
  AutomationConditions,
  AutomationDraftContext,
  AutomationExecution,
  AutomationExecutionStatus,
  AutomationRule,
  AutomationRuleInput,
  AutomationTrigger,
} from "../../../../packages/core/src/automation/types.ts";
export {
  AUTOMATION_ACTIONS,
  AUTOMATION_ACTION_IDS,
} from "../../../../packages/core/src/automation/types.ts";
export { AUTOMATION_TRIGGER } from "../../../../packages/core/src/automation/rules.ts";

import type {
  AutomationExecution,
  AutomationRule,
  AutomationRuleInput,
} from "../../../../packages/core/src/automation/types.ts";

export interface AutomationRulesResponse {
  rules: AutomationRule[];
}

export interface AutomationSaveRuleRequest {
  rule: AutomationRuleInput;
}

export interface AutomationSaveRuleResponse {
  rule: AutomationRule;
  rules: AutomationRule[];
}

export interface AutomationToggleRuleRequest {
  id: string;
  enabled: boolean;
}

export interface AutomationToggleRuleResponse {
  rule: AutomationRule;
}

export interface AutomationDeleteRuleRequest {
  id: string;
}

export interface AutomationDeleteRuleResponse {
  deleted: boolean;
}

export interface AutomationPreviewRequest {
  draftId: string;
  title?: string;
  markdown?: string;
}

export interface AutomationPreviewResponse {
  executions: AutomationExecution[];
}

export interface AutomationRunLogResponse {
  executions: AutomationExecution[];
}
