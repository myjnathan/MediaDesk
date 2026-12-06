import fsp from "node:fs/promises";
import path from "node:path";
import type { PlatformId } from "./platforms.ts";
import type { FixtureMapping } from "./base-adapter.ts";

export class FixtureRecorderError extends Error {
  readonly platform: PlatformId;

  constructor(platform: PlatformId, reason: string) {
    super(`FixtureRecorderError: platform=${platform} reason=${reason}`);
    this.name = "FixtureRecorderError";
    this.platform = platform;
  }
}

export const FIXTURE_MAPPINGS: Readonly<Record<PlatformId, FixtureMapping>> = {
  douyin: {
    accountName: "user.nickname",
    followers: "stats.follower_count",
    viewsLast7d: "metrics.play_count_7d",
  },
  xiaohongshu: {
    accountName: "data.nickname",
    followers: "data.fans",
    viewsLast7d: "data.weekly_views",
  },
  "wechat-mp": {
    accountName: "account.nick_name",
    followers: "stat.total_followers",
    viewsLast7d: "stat.weekly_reads",
  },
  "wechat-channels": {
    accountName: "finder.nickname",
    followers: "stat.followers",
    viewsLast7d: "stat.plays_7d",
  },
  woshipm: {
    accountName: "author.name",
    followers: "fans",
    viewsLast7d: "article_views_7d",
  },
  sspai: {
    accountName: "user.nickname",
    followers: "followers",
    viewsLast7d: "matrix.views_7d",
  },
  uisdc: {
    accountName: "member.name",
    followers: "followers",
    viewsLast7d: "works.views_7d",
  },
  x: {
    accountName: "data.name",
    followers: "data.public_metrics.followers_count",
    viewsLast7d: "stats.impressions_7d",
  },
};

const SENSITIVE_KEY = /(?:^|[._-])(?:cookie|authorization|token|csrf|session)(?:$|[._-])/i;
const EMAIL_PATTERN = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const PHONE_PATTERN = /(?<!\d)1[3-9]\d{9}(?!\d)/g;

const ACCOUNT_PLACEHOLDER = "<account>";

function readPath(root: unknown, fieldPath: string): unknown {
  let current: unknown = root;
  for (const key of fieldPath.split(".")) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function writePath(root: Record<string, unknown>, fieldPath: string, value: unknown): void {
  const keys = fieldPath.split(".");
  let current = root;
  for (const key of keys.slice(0, -1)) {
    if (current[key] === null || typeof current[key] !== "object") {
      current[key] = {};
    }
    current = current[key] as Record<string, unknown>;
  }
  current[keys[keys.length - 1]!] = value;
}

function dropSensitiveKeys(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) dropSensitiveKeys(item);
    return;
  }
  if (value === null || typeof value !== "object") return;
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (SENSITIVE_KEY.test(key)) {
      delete record[key];
    } else {
      dropSensitiveKeys(record[key]);
    }
  }
}

export function sanitizeFixture(
  platform: PlatformId,
  raw: string,
  mapping: FixtureMapping = FIXTURE_MAPPINGS[platform],
): { json: string; replacements: number } {
  if (!mapping) {
    throw new FixtureRecorderError(platform, "unsupported platform");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new FixtureRecorderError(platform, "invalid JSON");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new FixtureRecorderError(platform, "expected a JSON object");
  }

  const accountName = readPath(parsed, mapping.accountName);
  if (typeof accountName !== "string" || accountName.trim().length === 0) {
    throw new FixtureRecorderError(platform, "invalid account name");
  }

  const followers = readPath(parsed, mapping.followers);
  if (typeof followers !== "number" || !Number.isInteger(followers) || followers < 0) {
    throw new FixtureRecorderError(platform, "invalid followers");
  }

  const viewsLast7d = readPath(parsed, mapping.viewsLast7d);
  if (typeof viewsLast7d !== "number" || !Number.isInteger(viewsLast7d) || viewsLast7d < 0) {
    throw new FixtureRecorderError(platform, "invalid viewsLast7d");
  }

  const projected: Record<string, unknown> = {};
  let replacements = 1;
  const redactedName = accountName
    .replace(EMAIL_PATTERN, () => `<redacted:${replacements++}>`)
    .replace(PHONE_PATTERN, () => `<redacted:${replacements++}>`);
  writePath(
    projected,
    mapping.accountName,
    redactedName === accountName ? ACCOUNT_PLACEHOLDER : redactedName,
  );
  writePath(projected, mapping.followers, followers);
  writePath(projected, mapping.viewsLast7d, viewsLast7d);
  dropSensitiveKeys(projected);

  return { json: JSON.stringify(projected, null, 2), replacements };
}

export async function recordFixture(options: {
  platform: PlatformId;
  raw: string;
  capturedAt: string;
  outputDir: string;
  enabled: boolean;
  now?: () => Date;
}): Promise<string | null> {
  if (!options.enabled) return null;

  const { json } = sanitizeFixture(options.platform, options.raw);
  const now = options.now ?? (() => new Date());
  const capturedAt = Number.isNaN(Date.parse(options.capturedAt))
    ? now().toISOString()
    : options.capturedAt;
  const stamp = capturedAt.replace(/[:.]/g, "-");
  const filename = `mediadesk-${options.platform}-${stamp}.json`;

  await fsp.mkdir(options.outputDir, { recursive: true });
  const target = path.join(options.outputDir, filename);
  const temp = `${target}.${process.pid}.tmp`;
  try {
    await fsp.writeFile(temp, json, { mode: 0o600 });
    await fsp.rename(temp, target);
  } catch (error) {
    await fsp.rm(temp, { force: true });
    throw new FixtureRecorderError(options.platform, "write failed");
  }
  return target;
}
