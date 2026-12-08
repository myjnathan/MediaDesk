// Local 自动化流程 domain. A rule binds the 草稿保存 trigger to an ordered,
// whitelisted chain of existing on-device actions. This module is pure data and
// constants (no node built-ins) so the renderer can import the action catalog.
import type { DraftTargetPlatform } from "../studio/draft-first.ts";

export type AutomationTrigger = "draft-save";

/** How an action behaves: read-only checks, local artifacts, or a schedule row. */
export type AutomationActionKind = "check" | "artifact" | "schedule";

export interface AutomationActionDefinition {
  label: string;
  kind: AutomationActionKind;
  /** Artifacts and schedules mutate storage; dry-run never runs them. */
  writes: boolean;
}

/**
 * The only actions a rule may run. Anything else — including push/publish
 * style node ids — is rejected by validation before a rule is stored.
 */
export const AUTOMATION_ACTIONS = {
  "style-check": { label: "文风检查", kind: "check", writes: false },
  "title-score": { label: "标题评分", kind: "check", writes: false },
  "wechat-preview": { label: "编译公众号预览", kind: "check", writes: false },
  "quote-card": { label: "生成 3:4 金句卡片", kind: "artifact", writes: true },
  cover: { label: "生成公众号封面", kind: "artifact", writes: true },
  "code-card": { label: "生成代码卡片", kind: "artifact", writes: true },
  "queue-schedule": { label: "排入下一个空队列时段", kind: "schedule", writes: true },
} as const satisfies Record<string, AutomationActionDefinition>;

export type AutomationActionId = keyof typeof AUTOMATION_ACTIONS;

export const AUTOMATION_ACTION_IDS = Object.keys(AUTOMATION_ACTIONS) as AutomationActionId[];

export interface AutomationConditions {
  platforms?: DraftTargetPlatform[];
  categories?: string[];
  keywords?: string[];
}

export interface AutomationRule {
  id: string;
  name: string;
  enabled: boolean;
  trigger: AutomationTrigger;
  conditions: Required<AutomationConditions>;
  actions: AutomationActionId[];
  createdAt: string;
  updatedAt: string;
}

/** The validated, storage-ready shape of a rule before it has an id/timestamps. */
export interface AutomationRuleInput {
  id?: string;
  name: string;
  enabled: boolean;
  trigger: AutomationTrigger;
  conditions: Required<AutomationConditions>;
  actions: AutomationActionId[];
}

export interface AutomationDraftContext {
  draftId: string;
  title: string;
  markdown: string;
  platform?: DraftTargetPlatform;
  category?: string;
}

export type AutomationValidationCode = "INVALID_PAYLOAD" | "INVALID_AUTOMATION_ACTION";

export type AutomationRuleValidation =
  | { ok: true; value: AutomationRuleInput }
  | { ok: false; code: AutomationValidationCode; message: string };

export interface AutomationActionOutcome {
  action: AutomationActionId;
  label: string;
  status: "ok" | "failed" | "skipped";
  detail?: string;
  data?: Record<string, unknown>;
}

export type AutomationExecutionStatus = "success" | "partial" | "failed" | "deduped" | "skipped";

export interface AutomationExecution {
  id: string;
  ruleId: string;
  ruleName: string;
  draftId: string;
  draftTitle: string;
  contentHash: string;
  dryRun: boolean;
  deduped: boolean;
  status: AutomationExecutionStatus;
  startedAt: string;
  actions: AutomationActionOutcome[];
}

export type AutomationActionExecutor = (
  context: AutomationDraftContext,
  rule: AutomationRule,
) => Promise<AutomationExecutorResult>;

export type AutomationExecutorResult =
  | { ok: true; detail?: string; data?: Record<string, unknown> }
  | { ok: false; detail: string };

export class AutomationError extends Error {
  readonly code: "INVALID_PAYLOAD" | "INVALID_AUTOMATION_ACTION" | "NOT_FOUND";
  /** The bare reason, without the `AutomationError: CODE:` prefix. */
  readonly detail: string;

  constructor(code: AutomationError["code"], message: string) {
    super(`AutomationError: ${code}: ${message}`);
    this.name = "AutomationError";
    this.code = code;
    this.detail = message;
  }
}
