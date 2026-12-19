// Per-platform copy variants. A variant is local text that overrides the
// master draft title/body for a single platform right before a Draft-First
// push. Validation is CJK/emoji-weighted (wide glyphs count as two units) so
// the X 280-character ceiling matches what the platform actually renders.
import type { StorageDriver } from "../storage/storage-driver.ts";
import type { DraftTargetPlatform } from "./draft-first.ts";
import { isDraftTarget } from "./draft-first.ts";
import { PLATFORM_LIMITS } from "./guardrail.ts";

export type ChannelVariantField = "title" | "body";

export interface VariantFieldLimit {
  field: ChannelVariantField;
  limit: number;
  used: number;
  remaining: number;
  overLimit: boolean;
}

export interface ChannelVariant {
  draftId: string;
  platform: DraftTargetPlatform;
  title: string;
  body: string;
  inheritTitle?: boolean;
  inheritBody?: boolean;
  updatedAt: string;
}

interface ChannelVariantInput {
  draftId: string;
  platform: DraftTargetPlatform;
  title: string;
  body: string;
  inheritTitle?: boolean;
  inheritBody?: boolean;
}

export type ChannelVariantValidation =
  | { ok: true; platform: DraftTargetPlatform; fields: VariantFieldLimit[] }
  | {
      ok: false;
      code: "INVALID_VARIANT";
      platform?: DraftTargetPlatform;
      field?: ChannelVariantField;
      message: string;
      fields: VariantFieldLimit[];
    };

export interface ResolvedChannelVariant {
  platform: DraftTargetPlatform;
  title: string;
  markdown: string;
  source: "variant" | "master";
}

// Title ceilings reuse the guardrail limits; X copy is a 280-weighted tweet.
export const CHANNEL_VARIANT_PROFILES: Record<
  DraftTargetPlatform,
  { title: number; body: number }
> = {
  ...PLATFORM_LIMITS,
  x: { title: 280, body: 280 },
};

const WIDE_CHAR =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}]/u;

export function countWeightedChars(text: string): number {
  let total = 0;
  for (const char of text) {
    total += WIDE_CHAR.test(char) ? 2 : 1;
  }
  return total;
}

function fieldLimit(
  field: ChannelVariantField,
  limit: number,
  text: string,
): VariantFieldLimit {
  const used = countWeightedChars(text);
  return { field, limit, used, remaining: limit - used, overLimit: used > limit };
}

export function validateChannelVariant(input: {
  platform: unknown;
  title?: unknown;
  body?: unknown;
}): ChannelVariantValidation {
  if (!isDraftTarget(input.platform)) {
    return {
      ok: false,
      code: "INVALID_VARIANT",
      message: `unknown platform: ${String(input.platform)}`,
      fields: [],
    };
  }
  const platform = input.platform;
  const title = input.title ?? "";
  const body = input.body ?? "";
  if (typeof title !== "string" || typeof body !== "string") {
    return {
      ok: false,
      code: "INVALID_VARIANT",
      platform,
      message: "variant title and body must be strings",
      fields: [],
    };
  }
  const profile = CHANNEL_VARIANT_PROFILES[platform];
  const fields = [
    fieldLimit("title", profile.title, title),
    fieldLimit("body", profile.body, body),
  ];
  const over = fields.find((field) => field.overLimit);
  if (over) {
    return {
      ok: false,
      code: "INVALID_VARIANT",
      platform,
      field: over.field,
      message: `${over.field} 超出 ${platform} 上限（剩余 ${over.remaining}）`,
      fields,
    };
  }
  return { ok: true, platform, fields };
}

export function resolveChannelVariant(input: {
  platform: DraftTargetPlatform;
  masterTitle: string;
  masterMarkdown: string;
  variant: ChannelVariant | null | undefined;
}): ResolvedChannelVariant {
  const variant = input.variant;
  if (variant) {
    const title = variant.inheritTitle === true ? input.masterTitle : variant.title;
    const body = variant.inheritBody === true ? input.masterMarkdown : variant.body;
    const validation = validateChannelVariant({ platform: input.platform, title, body });
    if (!validation.ok && (variant.inheritTitle || variant.inheritBody)) {
      throw new ChannelVariantError("INVALID_VARIANT", validation.message);
    }
    if (validation.ok) {
      return {
        platform: input.platform,
        title,
        markdown: body,
        source: "variant",
      };
    }
  }
  return {
    platform: input.platform,
    title: input.masterTitle,
    markdown: input.masterMarkdown,
    source: "master",
  };
}

type VariantStorage = Pick<StorageDriver, "readJson" | "writeJson">;

type ChannelVariantErrorCode = "INVALID_VARIANT" | "CORRUPT_STORE";

export class ChannelVariantError extends Error {
  readonly code: ChannelVariantErrorCode;

  constructor(code: ChannelVariantErrorCode, message: string) {
    super(`ChannelVariantError: ${code}: ${message}`);
    this.name = "ChannelVariantError";
    this.code = code;
  }
}

export const CHANNEL_VARIANTS_STORAGE_KEY = "studio/channel-variants.json";

interface ChannelVariantStoreOptions {
  storage: VariantStorage;
  now?: () => Date;
}

export class ChannelVariantStore {
  readonly #storage: VariantStorage;
  readonly #now: () => Date;
  #chain: Promise<void> = Promise.resolve();

  constructor(options: ChannelVariantStoreOptions) {
    this.#storage = options.storage;
    this.#now = options.now ?? (() => new Date());
  }

  async get(draftId: string, platform: DraftTargetPlatform): Promise<ChannelVariant | null> {
    const all = await this.#readAll();
    return all.find((item) => item.draftId === draftId && item.platform === platform) ?? null;
  }

  async list(draftId?: string): Promise<ChannelVariant[]> {
    const all = await this.#readAll();
    return draftId === undefined ? all : all.filter((item) => item.draftId === draftId);
  }

  async resolve(
    draftId: string,
    platform: DraftTargetPlatform,
    masterTitle: string,
    masterMarkdown: string,
  ): Promise<ResolvedChannelVariant> {
    return resolveChannelVariant({
      platform,
      masterTitle,
      masterMarkdown,
      variant: await this.get(draftId, platform),
    });
  }

  async save(input: ChannelVariantInput): Promise<ChannelVariant> {
    const draftId = typeof input.draftId === "string" ? input.draftId.trim() : "";
    if (draftId.length === 0) {
      throw new ChannelVariantError("INVALID_VARIANT", "draftId is required");
    }
    if (!isDraftTarget(input.platform)) {
      throw new ChannelVariantError("INVALID_VARIANT", `unknown platform: ${String(input.platform)}`);
    }
    if (typeof input.title !== "string" || typeof input.body !== "string") {
      throw new ChannelVariantError("INVALID_VARIANT", "variant title and body must be strings");
    }
    const record: ChannelVariant = {
      draftId,
      platform: input.platform,
      title: input.title,
      body: input.body,
      ...(input.inheritTitle ? { inheritTitle: true } : {}),
      ...(input.inheritBody ? { inheritBody: true } : {}),
      updatedAt: this.#now().toISOString(),
    };
    return this.#exclusive(async () => {
      const all = await this.#readAll();
      const index = all.findIndex(
        (item) => item.draftId === record.draftId && item.platform === record.platform,
      );
      if (index >= 0) all[index] = record;
      else all.push(record);
      await this.#writeAll(all);
      return record;
    });
  }

  async remove(draftId: string, platform: DraftTargetPlatform): Promise<boolean> {
    return this.#exclusive(async () => {
      const all = await this.#readAll();
      const next = all.filter(
        (item) => !(item.draftId === draftId && item.platform === platform),
      );
      if (next.length === all.length) return false;
      await this.#writeAll(next);
      return true;
    });
  }

  async #readAll(): Promise<ChannelVariant[]> {
    let raw: unknown;
    try {
      raw = await this.#storage.readJson(CHANNEL_VARIANTS_STORAGE_KEY);
    } catch {
      throw new ChannelVariantError("CORRUPT_STORE", "channel variant store is not valid JSON");
    }
    if (raw === null || raw === undefined) return [];
    if (!Array.isArray(raw)) {
      throw new ChannelVariantError("CORRUPT_STORE", "channel variant store must be an array");
    }
    return raw as ChannelVariant[];
  }

  async #writeAll(variants: ChannelVariant[]): Promise<void> {
    await this.#storage.writeJson(CHANNEL_VARIANTS_STORAGE_KEY, variants);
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
