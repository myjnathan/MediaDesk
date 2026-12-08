// Rule validation and matching for the local automation domain. Pure data
// helpers: the shell validates before persisting, and the engine reuses the
// exact same predicate when a draft save fans out to enabled rules.
import { isDraftTarget, type DraftTargetPlatform } from "../studio/draft-first.ts";
import {
  AUTOMATION_ACTIONS,
  type AutomationActionId,
  type AutomationConditions,
  type AutomationDraftContext,
  type AutomationRuleInput,
  type AutomationRuleValidation,
  type AutomationTrigger,
} from "./types.ts";

export const AUTOMATION_TRIGGER: AutomationTrigger = "draft-save";
const MAX_AUTOMATION_NAME = 80;
const MAX_AUTOMATION_TERMS = 20;
const MAX_RULE_ID = 128;
const MAX_TERM_LENGTH = 40;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function invalid(message: string): AutomationRuleValidation {
  return { ok: false, code: "INVALID_PAYLOAD", message };
}

function invalidAction(message: string): AutomationRuleValidation {
  return { ok: false, code: "INVALID_AUTOMATION_ACTION", message };
}

function readTerms(
  value: unknown,
  field: string,
): { ok: true; terms: string[] } | { ok: false; message: string } {
  if (value === undefined || value === null) return { ok: true, terms: [] };
  if (!Array.isArray(value)) return { ok: false, message: `${field} must be an array` };
  const terms: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") return { ok: false, message: `${field} must contain strings` };
    const term = item.trim();
    if (term.length === 0) continue;
    if (term.length > MAX_TERM_LENGTH) {
      return { ok: false, message: `${field} terms must be at most ${MAX_TERM_LENGTH} characters` };
    }
    const key = term.toLowerCase();
    if (!terms.some((existing) => existing.toLowerCase() === key)) terms.push(term);
    if (terms.length > MAX_AUTOMATION_TERMS) {
      return { ok: false, message: `${field} supports at most ${MAX_AUTOMATION_TERMS} terms` };
    }
  }
  return { ok: true, terms };
}

function readPlatforms(
  value: unknown,
): { ok: true; platforms: DraftTargetPlatform[] } | { ok: false; message: string } {
  if (value === undefined || value === null) return { ok: true, platforms: [] };
  if (!Array.isArray(value)) return { ok: false, message: "platforms must be an array" };
  const platforms: DraftTargetPlatform[] = [];
  for (const item of value) {
    if (!isDraftTarget(item)) return { ok: false, message: `unknown platform: ${String(item)}` };
    if (!platforms.includes(item)) platforms.push(item);
  }
  return { ok: true, platforms };
}

function readActions(
  value: unknown,
): { ok: true; actions: AutomationActionId[] } | { ok: false; validation: AutomationRuleValidation } {
  if (!Array.isArray(value) || value.length === 0) {
    return { ok: false, validation: invalid("actions must be a non-empty array") };
  }
  const actions: AutomationActionId[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !Object.hasOwn(AUTOMATION_ACTIONS, item)) {
      return {
        ok: false,
        validation: invalidAction(`action ${String(item)} is not an allowed local action`),
      };
    }
    const action = item as AutomationActionId;
    if (actions.includes(action)) {
      return { ok: false, validation: invalid(`action ${action} is listed twice`) };
    }
    actions.push(action);
  }
  return { ok: true, actions };
}

/** Whitelist-only rule validation: push/publish ids are rejected outright. */
export function validateRuleInput(input: unknown): AutomationRuleValidation {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return invalid("rule must be an object");
  }
  const record = input as Record<string, unknown>;
  const name = text(record.name);
  if (name.length === 0 || name.length > MAX_AUTOMATION_NAME) {
    return invalid(`name must be 1-${MAX_AUTOMATION_NAME} characters`);
  }
  if (record.trigger !== AUTOMATION_TRIGGER) {
    return invalid(`trigger must be ${AUTOMATION_TRIGGER}`);
  }
  if (typeof record.enabled !== "boolean") return invalid("enabled must be a boolean");
  let id: string | undefined;
  if (record.id !== undefined) {
    id = text(record.id);
    if (id.length === 0 || id.length > MAX_RULE_ID) return invalid("id is not valid");
  }
  const rawConditions = record.conditions === undefined ? {} : record.conditions;
  if (typeof rawConditions !== "object" || rawConditions === null || Array.isArray(rawConditions)) {
    return invalid("conditions must be an object");
  }
  const conditionsRecord = rawConditions as Record<string, unknown>;
  const platforms = readPlatforms(conditionsRecord.platforms);
  if (!platforms.ok) return invalid(platforms.message);
  const categories = readTerms(conditionsRecord.categories, "categories");
  if (!categories.ok) return invalid(categories.message);
  const keywords = readTerms(conditionsRecord.keywords, "keywords");
  if (!keywords.ok) return invalid(keywords.message);
  const actions = readActions(record.actions);
  if (!actions.ok) return actions.validation;

  const value: AutomationRuleInput = {
    name,
    enabled: record.enabled,
    trigger: AUTOMATION_TRIGGER,
    conditions: {
      platforms: platforms.platforms,
      categories: categories.terms,
      keywords: keywords.terms,
    },
    actions: actions.actions,
  };
  if (id !== undefined) value.id = id;
  return { ok: true, value };
}

function lower(value: string): string {
  return value.trim().toLowerCase();
}

/** AND across condition groups, OR within each group; empty groups match all. */
export function conditionMatches(
  conditions: AutomationConditions,
  context: AutomationDraftContext,
): boolean {
  const platforms = conditions.platforms ?? [];
  if (platforms.length > 0) {
    if (!context.platform || !platforms.includes(context.platform)) return false;
  }
  const categories = conditions.categories ?? [];
  if (categories.length > 0) {
    const category = lower(context.category ?? extractCategory(context.markdown));
    const wanted = categories.map(lower).filter((term) => term.length > 0);
    if (wanted.length > 0 && !wanted.some((term) => category.includes(term))) return false;
  }
  const keywords = conditions.keywords ?? [];
  if (keywords.length > 0) {
    const haystack = `${context.title}\n${context.markdown}`.toLowerCase();
    if (!keywords.some((term) => haystack.includes(term.toLowerCase()))) return false;
  }
  return true;
}

/** Reads `category:` / `分类:` from YAML frontmatter; empty when absent. */
function extractCategory(markdown: string): string {
  const source = typeof markdown === "string" ? markdown : "";
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
  if (!frontmatter) return "";
  for (const line of (frontmatter[1] ?? "").split(/\r?\n/)) {
    const pair = /^\s*(?:category|分类)\s*:\s*(.+?)\s*$/iu.exec(line);
    if (!pair) continue;
    const value = (pair[1] ?? "").trim().replace(/^["']|["']$/g, "");
    if (value.length > 0) return value;
  }
  return "";
}

export interface AutomationDraftLike {
  id: string;
  title: string;
  markdown: string;
  platform?: DraftTargetPlatform;
}

export function buildDraftContext(
  draft: AutomationDraftLike,
  patch: { title?: string; markdown?: string } = {},
): AutomationDraftContext {
  const title = patch.title ?? draft.title ?? "";
  const markdown = patch.markdown ?? draft.markdown ?? "";
  const context: AutomationDraftContext = { draftId: draft.id, title, markdown };
  if (draft.platform) context.platform = draft.platform;
  const category = extractCategory(markdown);
  if (category.length > 0) context.category = category;
  return context;
}
