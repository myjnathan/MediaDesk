// StorageDriver-backed marketing calendar: local settings only, and the two
// actions it offers — expand an existing template into a local draft, or place
// that draft into an open EXP-001 queue slot. It never pushes or publishes.
import type { DraftRecord } from "../facade/media-desk-runtime.ts";
import type { StorageDriver } from "../storage/storage-driver.ts";
import type { ScheduleCreateInput, ScheduleItem, UpcomingSlot } from "../schedule/types.ts";
import type { PlatformSlotConfig } from "../schedule/types.ts";
import {
  DEFAULT_HORIZON_DAYS,
  isValidTimeZone,
  listOpenSlots,
  resolveZonedInstant,
} from "../schedule/queue-slots.ts";
import { isDraftTarget, type DraftTargetPlatform } from "../studio/draft-first.ts";
import { resolveTemplate } from "../templates/templates.ts";
import {
  DEFAULT_CALENDAR_TIMEZONE,
  DEFAULT_LEAD_DAYS,
  MAX_LEAD_DAYS,
  addDaysToDateKey,
  listUpcomingNodes,
  normalizeDateKey,
  type ListUpcomingNodesResult,
} from "./nodes.ts";

export const CALENDAR_SETTINGS_KEY = "calendar/settings.json";

const MAX_SLOT_SCAN = 10_000;
const DAY_MS = 86_400_000;

export type MarketingCalendarStoreErrorCode =
  | "INVALID_TIMEZONE"
  | "INVALID_PAYLOAD"
  | "TEMPLATE_NOT_FOUND"
  | "TEMPLATE_INVALID"
  | "SCHEDULE_INVALID";

export class MarketingCalendarError extends Error {
  readonly code: MarketingCalendarStoreErrorCode;

  constructor(code: MarketingCalendarStoreErrorCode, message: string) {
    super(message);
    this.name = "MarketingCalendarError";
    this.code = code;
  }
}

export interface MarketingCalendarSettings {
  timezone: string;
  leadDays: number;
}

export interface TemplateSource {
  id: string;
  name: string;
  body: string;
}

interface TemplatePort {
  list(): Promise<TemplateSource[]>;
}

interface DraftPort {
  createDraft(input?: { title?: string; markdown?: string }): Promise<DraftRecord>;
}

interface SchedulePort {
  list(): Promise<ScheduleItem[]>;
  create(input: ScheduleCreateInput): Promise<ScheduleItem>;
}

interface QueuePort {
  listConfigs(): Promise<PlatformSlotConfig[]>;
}

type CalendarStorage = Pick<StorageDriver, "readJson" | "writeJson">;

export interface MarketingCalendarStoreOptions {
  storage: CalendarStorage;
  templates: TemplatePort;
  drafts: DraftPort;
  schedule: SchedulePort;
  queue: QueuePort;
  now?: () => Date;
}

export interface CreateDraftFromNodeInput {
  templateId: string;
  nodeDate: string;
  title?: string;
  timezone?: string;
}

export interface CreateDraftFromNodeResult {
  draft: DraftRecord;
  text: string;
  nodeDate: string;
  timezone: string;
}

export interface ScheduleNodeInput {
  nodeDate: string;
  platform: string;
  templateId?: string;
  draftId?: string;
  title?: string;
  leadDays?: number;
  timezone?: string;
}

export type ScheduleNodeResult =
  | {
      scheduled: true;
      draft: DraftRecord | null;
      item: ScheduleItem;
      slot: UpcomingSlot;
      guardrail: null;
      targetDate: string;
    }
  | {
      scheduled: false;
      draft: null;
      item: null;
      slot: null;
      guardrail: string;
      targetDate: string;
    };

export interface ListNodesInput {
  timezone?: unknown;
  leadDays?: unknown;
  from?: unknown;
  to?: unknown;
}

function clampLeadDays(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(MAX_LEAD_DAYS, Math.max(0, Math.trunc(value)));
}

function normalizeSettings(timezone: unknown, leadDays: unknown): MarketingCalendarSettings {
  const zone =
    typeof timezone === "string" && timezone.trim().length > 0
      ? timezone.trim()
      : DEFAULT_CALENDAR_TIMEZONE;
  if (!isValidTimeZone(zone)) {
    throw new MarketingCalendarError("INVALID_TIMEZONE", `无效的时区：${zone}`);
  }
  let days = DEFAULT_LEAD_DAYS;
  if (leadDays !== undefined) {
    if (typeof leadDays !== "number" || !Number.isInteger(leadDays) || leadDays < 0 || leadDays > MAX_LEAD_DAYS) {
      throw new MarketingCalendarError(
        "INVALID_PAYLOAD",
        `leadDays 必须是 0-${MAX_LEAD_DAYS} 的整数`,
      );
    }
    days = leadDays;
  }
  return { timezone: zone, leadDays: days };
}

export class MarketingCalendarStore {
  readonly #storage: CalendarStorage;
  readonly #templates: TemplatePort;
  readonly #drafts: DraftPort;
  readonly #schedule: SchedulePort;
  readonly #queue: QueuePort;
  readonly #now: () => Date;
  #chain: Promise<void> = Promise.resolve();

  constructor(options: MarketingCalendarStoreOptions) {
    this.#storage = options.storage;
    this.#templates = options.templates;
    this.#drafts = options.drafts;
    this.#schedule = options.schedule;
    this.#queue = options.queue;
    this.#now = options.now ?? (() => new Date());
  }

  async getSettings(): Promise<MarketingCalendarSettings> {
    let raw: unknown;
    try {
      raw = await this.#storage.readJson(CALENDAR_SETTINGS_KEY);
    } catch {
      throw new MarketingCalendarError("INVALID_PAYLOAD", "日历设置不是有效的 JSON");
    }
    if (raw === null || raw === undefined) return normalizeSettings(undefined, undefined);
    if (typeof raw !== "object" || Array.isArray(raw)) {
      throw new MarketingCalendarError("INVALID_PAYLOAD", "日历设置格式不正确");
    }
    const record = raw as Record<string, unknown>;
    return normalizeSettings(record.timezone, record.leadDays);
  }

  async saveSettings(input: { timezone?: unknown; leadDays?: unknown } = {}): Promise<MarketingCalendarSettings> {
    return this.#exclusive(async () => {
      const current = await this.getSettings();
      const settings = normalizeSettings(
        input.timezone === undefined ? current.timezone : input.timezone,
        input.leadDays === undefined ? current.leadDays : input.leadDays,
      );
      await this.#storage.writeJson(CALENDAR_SETTINGS_KEY, settings);
      return settings;
    });
  }

  async listNodes(input: ListNodesInput = {}): Promise<ListUpcomingNodesResult> {
    const settings = await this.getSettings();
    const timezone =
      typeof input.timezone === "string" && input.timezone.trim().length > 0
        ? input.timezone.trim()
        : settings.timezone;
    if (!isValidTimeZone(timezone)) {
      return { ok: false, code: "INVALID_TIMEZONE", message: `无效的时区：${timezone}` };
    }
    const leadDays =
      typeof input.leadDays === "number" ? clampLeadDays(input.leadDays, settings.leadDays) : settings.leadDays;
    return listUpcomingNodes({
      timezone,
      now: this.#now(),
      leadDays,
      ...(typeof input.from === "string" ? { from: input.from } : {}),
      ...(typeof input.to === "string" ? { to: input.to } : {}),
    });
  }

  async createDraftFromNode(input: CreateDraftFromNodeInput): Promise<CreateDraftFromNodeResult> {
    const nodeDate = normalizeDateKey(input.nodeDate);
    if (!nodeDate) {
      throw new MarketingCalendarError("INVALID_PAYLOAD", "nodeDate 必须是 YYYY-MM-DD");
    }
    const settings = await this.getSettings();
    const timezone =
      typeof input.timezone === "string" && input.timezone.trim().length > 0
        ? input.timezone.trim()
        : settings.timezone;
    if (!isValidTimeZone(timezone)) {
      throw new MarketingCalendarError("INVALID_TIMEZONE", `无效的时区：${timezone}`);
    }
    const templates = await this.#templates.list();
    const template = templates.find((entry) => entry.id === input.templateId);
    if (!template) {
      throw new MarketingCalendarError("TEMPLATE_NOT_FOUND", `模板不存在：${input.templateId}`);
    }
    const [year, month, day] = nodeDate.split("-").map(Number) as [number, number, number];
    const noon =
      resolveZonedInstant(year, month, day, 12, 0, timezone) ??
      new Date(Date.UTC(year, month - 1, day, 12)).toISOString();
    const title =
      typeof input.title === "string" && input.title.trim().length > 0
        ? input.title.trim()
        : template.name;
    const resolved = resolveTemplate({
      template: template.body,
      variables: { title },
      now: noon,
      timeZone: timezone,
    });
    if (!resolved.ok) {
      throw new MarketingCalendarError("TEMPLATE_INVALID", resolved.message);
    }
    const draft = await this.#drafts.createDraft({ title, markdown: resolved.text });
    return { draft, text: resolved.text, nodeDate, timezone };
  }

  async scheduleNodeToQueue(input: ScheduleNodeInput): Promise<ScheduleNodeResult> {
    const nodeDate = normalizeDateKey(input.nodeDate);
    if (!nodeDate) {
      throw new MarketingCalendarError("INVALID_PAYLOAD", "nodeDate 必须是 YYYY-MM-DD");
    }
    if (!isDraftTarget(input.platform)) {
      throw new MarketingCalendarError("INVALID_PAYLOAD", `未知平台：${String(input.platform)}`);
    }
    const platform: DraftTargetPlatform = input.platform;
    const settings = await this.getSettings();
    const leadDays = clampLeadDays(input.leadDays, settings.leadDays);
    const targetDate = addDaysToDateKey(nodeDate, -leadDays);
    const config = (await this.#queue.listConfigs()).find((entry) => entry.platform === platform);
    if (!config) {
      return this.#guardrail(targetDate, `尚未为该平台配置队列时段，请先在排期中保存每周时段：${platform}`);
    }
    const [ty, tm, td] = targetDate.split("-").map(Number) as [number, number, number];
    const targetInstant = resolveZonedInstant(ty, tm, td, 0, 0, config.timezone);
    if (!targetInstant) {
      return this.#guardrail(targetDate, `无法在时区 ${config.timezone} 解析节点日期 ${targetDate}`);
    }
    const now = this.#now();
    if (Number.isNaN(now.getTime())) {
      throw new MarketingCalendarError("INVALID_PAYLOAD", "now 必须是有效时间");
    }
    const items = await this.#schedule.list();
    const occupied = items
      .filter(
        (item) =>
          item.platform === platform &&
          typeof item.plannedAt === "string" &&
          item.status !== "completed" &&
          item.status !== "draft",
      )
      .map((item) => item.plannedAt as string);
    const targetMs = Date.parse(targetInstant);
    const daysUntil = Math.max(0, Math.ceil((targetMs - now.getTime()) / DAY_MS));
    const horizonDays = Math.min(800, Math.max(DEFAULT_HORIZON_DAYS, daysUntil + 8));
    const open = listOpenSlots({
      timezone: config.timezone,
      slots: config.slots,
      occupied,
      now,
      count: MAX_SLOT_SCAN,
      horizonDays,
    });
    const before = open.filter((slot) => Date.parse(slot.plannedAt) < targetMs);
    const slot = before[before.length - 1];
    if (!slot) {
      return this.#guardrail(targetDate, `节点「${nodeDate}」在 ${targetDate} 前没有可用的开放时段。`);
    }

    let draft: DraftRecord | null = null;
    let draftId: string;
    if (typeof input.draftId === "string" && input.draftId.trim().length > 0) {
      draftId = input.draftId.trim();
    } else if (typeof input.templateId === "string" && input.templateId.trim().length > 0) {
      const created = await this.createDraftFromNode({
        templateId: input.templateId.trim(),
        nodeDate,
        ...(input.title !== undefined ? { title: input.title } : {}),
        timezone: settings.timezone,
      });
      draft = created.draft;
      draftId = created.draft.id;
    } else {
      throw new MarketingCalendarError("INVALID_PAYLOAD", "templateId 或 draftId 必须提供一个");
    }

    const item = await this.#schedule.create({
      draftId,
      platform,
      plannedAt: slot.plannedAt,
      guardrailPassed: true,
    });
    return { scheduled: true, draft, item, slot, guardrail: null, targetDate };
  }

  #guardrail(targetDate: string, message: string): ScheduleNodeResult {
    return { scheduled: false, draft: null, item: null, slot: null, guardrail: message, targetDate };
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
