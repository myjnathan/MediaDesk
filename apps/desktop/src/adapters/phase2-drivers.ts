import type { AccountMetricSnapshot } from "./platforms.ts";
import { parseMappedFixture, type FixtureMapping } from "./base-adapter.ts";

export const PHASE2_DRIVER_PLATFORMS = [
  "wechat-channels",
  "woshipm",
  "sspai",
  "uisdc",
] as const;

export type Phase2DriverPlatform = (typeof PHASE2_DRIVER_PLATFORMS)[number];

export interface Phase2DriverDefinition {
  url: string;
  mapping: FixtureMapping;
}

// Same-origin creator endpoints and field mappings for the Phase-2 platforms.
// The page executor runs the fetch inside the authenticated Chromium session,
// so cookies and platform request signatures come from the page itself.
export const PHASE2_DRIVER_DEFINITIONS: Readonly<
  Record<Phase2DriverPlatform, Phase2DriverDefinition>
> = {
  "wechat-channels": {
    url: "https://channels.weixin.qq.com/platform/data/overview",
    mapping: {
      accountName: "finder.nickname",
      followers: "stat.followers",
      viewsLast7d: "stat.plays_7d",
    },
  },
  woshipm: {
    url: "https://www.woshipm.com/api/creator/profile",
    mapping: {
      accountName: "author.name",
      followers: "fans",
      viewsLast7d: "article_views_7d",
    },
  },
  sspai: {
    url: "https://sspai.com/api/v1/user/me",
    mapping: {
      accountName: "user.nickname",
      followers: "followers",
      viewsLast7d: "matrix.views_7d",
    },
  },
  uisdc: {
    url: "https://www.uisdc.com/api/creator/member",
    mapping: {
      accountName: "member.name",
      followers: "followers",
      viewsLast7d: "works.views_7d",
    },
  },
};

export function isPhase2DriverPlatform(value: unknown): value is Phase2DriverPlatform {
  return (
    typeof value === "string" &&
    (PHASE2_DRIVER_PLATFORMS as readonly string[]).includes(value)
  );
}

export function buildPhase2SnapshotScript(platform: Phase2DriverPlatform): string {
  const definition = PHASE2_DRIVER_DEFINITIONS[platform];
  return `(async () => {
  const response = await fetch(${JSON.stringify(definition.url)}, { credentials: "include" });
  return {
    status: response.status,
    body: response.ok ? await response.json() : null,
  };
})()`;
}

export function parsePhase2Snapshot(
  platform: Phase2DriverPlatform,
  body: unknown,
  capturedAt: string,
): AccountMetricSnapshot {
  const fixture = typeof body === "string" ? body : JSON.stringify(body ?? null);
  return parseMappedFixture(
    platform,
    fixture,
    capturedAt,
    PHASE2_DRIVER_DEFINITIONS[platform].mapping,
  );
}
