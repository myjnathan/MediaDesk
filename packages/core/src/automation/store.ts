// Persistence for automation rules and the execution log. Both live behind the
// StorageDriver so the engine writes only to the local data directory; writes
// are serialized so concurrent saves cannot interleave rule edits.
import { randomUUID } from "node:crypto";
import type { StorageDriver } from "../storage/storage-driver.ts";
import { validateRuleInput } from "./rules.ts";
import {
  AutomationError,
  type AutomationExecution,
  type AutomationRule,
  type AutomationRuleInput,
} from "./types.ts";

const AUTOMATION_RULES_KEY = "automation/rules.json";
const AUTOMATION_EXECUTIONS_KEY = "automation/executions.json";
const MAX_AUTOMATION_EXECUTIONS = 200;

type AutomationStorage = Pick<StorageDriver, "readJson" | "writeJson">;

export interface AutomationStoreOptions {
  storage: AutomationStorage;
  now?: () => Date;
  idFactory?: () => string;
  maxExecutions?: number;
}

function compareRules(a: AutomationRule, b: AutomationRule): number {
  const byCreated = a.createdAt.localeCompare(b.createdAt);
  return byCreated !== 0 ? byCreated : a.id.localeCompare(b.id);
}

export class AutomationStore {
  readonly #storage: AutomationStorage;
  readonly #now: () => Date;
  readonly #idFactory: () => string;
  readonly #maxExecutions: number;
  #chain: Promise<void> = Promise.resolve();

  constructor(options: AutomationStoreOptions) {
    this.#storage = options.storage;
    this.#now = options.now ?? (() => new Date());
    this.#idFactory = options.idFactory ?? (() => randomUUID());
    this.#maxExecutions = options.maxExecutions ?? MAX_AUTOMATION_EXECUTIONS;
  }

  async listRules(): Promise<AutomationRule[]> {
    return (await this.#readRules()).sort(compareRules);
  }

  async getRule(id: string): Promise<AutomationRule | null> {
    return (await this.#readRules()).find((rule) => rule.id === id) ?? null;
  }

  async saveRule(input: AutomationRuleInput | unknown): Promise<AutomationRule> {
    const validation = validateRuleInput(input);
    if (!validation.ok) throw new AutomationError(validation.code, validation.message);
    const value = validation.value;
    return this.#exclusive(async () => {
      const rules = await this.#readRules();
      const existingIndex =
        value.id !== undefined ? rules.findIndex((rule) => rule.id === value.id) : -1;
      const existing = existingIndex >= 0 ? rules[existingIndex]! : null;
      if (value.id !== undefined && existingIndex < 0) {
        throw new AutomationError("NOT_FOUND", `rule ${value.id} does not exist`);
      }
      const stamp = this.#now().toISOString();
      const rule: AutomationRule = {
        id: existing ? existing.id : `rule_${this.#idFactory()}`,
        name: value.name,
        enabled: value.enabled,
        trigger: value.trigger,
        conditions: value.conditions,
        actions: [...value.actions],
        createdAt: existing ? existing.createdAt : stamp,
        updatedAt: stamp,
      };
      if (existingIndex >= 0) rules[existingIndex] = rule;
      else rules.push(rule);
      await this.#writeRules(rules);
      return rule;
    });
  }

  async toggleRule(id: string, enabled: boolean): Promise<AutomationRule> {
    if (typeof id !== "string" || id.trim().length === 0) {
      throw new AutomationError("INVALID_PAYLOAD", "rule id is required");
    }
    if (typeof enabled !== "boolean") {
      throw new AutomationError("INVALID_PAYLOAD", "enabled must be a boolean");
    }
    return this.#exclusive(async () => {
      const rules = await this.#readRules();
      const index = rules.findIndex((rule) => rule.id === id);
      if (index < 0) throw new AutomationError("NOT_FOUND", `rule ${id} does not exist`);
      const updated: AutomationRule = {
        ...rules[index]!,
        enabled,
        updatedAt: this.#now().toISOString(),
      };
      rules[index] = updated;
      await this.#writeRules(rules);
      return updated;
    });
  }

  async deleteRule(id: string): Promise<boolean> {
    if (typeof id !== "string" || id.trim().length === 0) {
      throw new AutomationError("INVALID_PAYLOAD", "rule id is required");
    }
    return this.#exclusive(async () => {
      const rules = await this.#readRules();
      const next = rules.filter((rule) => rule.id !== id);
      if (next.length === rules.length) return false;
      await this.#writeRules(next);
      return true;
    });
  }

  /** Newest-first execution log, capped to the retained history. */
  async listExecutions(limit = 50): Promise<AutomationExecution[]> {
    const all = await this.#readExecutions();
    const requested = Number.isFinite(limit) ? Math.floor(limit) : 50;
    const size = Math.max(1, Math.min(requested, this.#maxExecutions));
    return all.slice(-size).reverse();
  }

  async appendExecution(execution: AutomationExecution): Promise<void> {
    await this.#exclusive(async () => {
      const all = await this.#readExecutions();
      all.push(execution);
      await this.#writeExecutions(all.slice(-this.#maxExecutions));
    });
  }

  async #readRules(): Promise<AutomationRule[]> {
    let raw: unknown;
    try {
      raw = await this.#storage.readJson(AUTOMATION_RULES_KEY);
    } catch {
      throw new AutomationError("INVALID_PAYLOAD", "automation rule store is not valid JSON");
    }
    if (raw === null || raw === undefined) return [];
    if (!Array.isArray(raw)) {
      throw new AutomationError("INVALID_PAYLOAD", "automation rule store must be an array");
    }
    return raw as AutomationRule[];
  }

  async #readExecutions(): Promise<AutomationExecution[]> {
    let raw: unknown;
    try {
      raw = await this.#storage.readJson(AUTOMATION_EXECUTIONS_KEY);
    } catch {
      throw new AutomationError("INVALID_PAYLOAD", "automation execution log is not valid JSON");
    }
    if (raw === null || raw === undefined) return [];
    if (!Array.isArray(raw)) {
      throw new AutomationError("INVALID_PAYLOAD", "automation execution log must be an array");
    }
    return raw as AutomationExecution[];
  }

  async #writeRules(rules: AutomationRule[]): Promise<void> {
    await this.#storage.writeJson(AUTOMATION_RULES_KEY, rules);
  }

  async #writeExecutions(executions: AutomationExecution[]): Promise<void> {
    await this.#storage.writeJson(AUTOMATION_EXECUTIONS_KEY, executions);
  }

  async #exclusive<T>(task: () => Promise<T>): Promise<T> {
    const previous = this.#chain;
    let release!: () => void;
    this.#chain = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await task();
    } finally {
      release();
    }
  }
}
